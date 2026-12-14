(function (root) {
  'use strict';

  var MAX_SFX_VOICES = 18;
  var MASTER_GAIN = 0.78;
  var SFX_GAIN = 0.72;
  var MUSIC_GAIN = 0.22;
  var REVERB_WET = 0.24;
  var SCHEDULE_AHEAD_SEC = 0.24;
  var SCHEDULER_INTERVAL_MS = 90;

  var state = {
    ctx: null,
    audioSupported: true,
    unlocked: false,
    soundEnabled: true,
    musicEnabled: false,
    hidden: typeof document !== 'undefined' && Boolean(document.hidden),
    masterGain: null,
    compressor: null,
    sfxGain: null,
    sfxBus: null,
    musicGain: null,
    musicBus: null,
    reverbNode: null,
    reverbReturn: null,
    reverbDucked: false,
    whiteNoiseBuffer: null,
    pinkNoiseBuffer: null,
    driveCurve: null,
    sfxVoices: new Set(),
    musicVoices: new Set(),
    fadingMusicVoices: new Set(),
    lastCueTimes: Object.create(null),
    scene: 'battle',
    sceneBus: null,
    musicTimer: null,
    musicPlaying: false,
    nextStepTime: 0,
    musicStep: 0,
    musicCycle: 0,
    visibilityBound: false
  };

  function safeNow(ctx) {
    try {
      return ctx && typeof ctx.currentTime === 'number' && isFinite(ctx.currentTime)
        ? ctx.currentTime
        : 0;
    } catch (_) {
      return 0;
    }
  }

  function clamp(val, min, max, fallback) {
    if (typeof val !== 'number' || !isFinite(val)) return fallback;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function jitter(base, ratio) {
    return base * (1 + (Math.random() * 2 - 1) * ratio);
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function getAudioContextCtor() {
    if (!root) return null;
    return root.AudioContext || root.webkitAudioContext || null;
  }

  function createNoiseBuffer(ctx, pink) {
    var length = Math.floor(ctx.sampleRate * 2);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    if (!pink) {
      for (var i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }
    // Paul Kellet's pink noise filter for warm acoustic air/wood textures
    var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (var j = 0; j < length; j++) {
      var white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      var sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[j] = clamp(sample, -1, 1, 0);
    }
    return buffer;
  }

  function createReverbImpulse(ctx) {
    var duration = 1.35;
    var rate = ctx.sampleRate;
    var length = Math.floor(rate * duration);
    var buffer = ctx.createBuffer(2, length, rate);
    var earlyTaps = [0.017, 0.029, 0.043, 0.061];

    for (var ch = 0; ch < 2; ch++) {
      var data = buffer.getChannelData(ch);
      var lp = 0;
      for (var i = 0; i < length; i++) {
        var t = i / rate;
        var decay = Math.pow(1 - t / duration, 2.8) * Math.exp(-t * 2.2);
        var raw = (Math.random() * 2 - 1) * decay;
        // Progressive warm damping so stone hall tail stays soft
        var alpha = 0.24 - 0.14 * (t / duration);
        lp = lp + alpha * (raw - lp);
        data[i] = lp * 0.85;
      }
      for (var e = 0; e < earlyTaps.length; e++) {
        var idx = Math.floor((earlyTaps[e] + (ch ? 0.004 : 0)) * rate);
        if (idx < length) {
          data[idx] += (ch === e % 2 ? 0.22 : 0.15) * Math.pow(0.75, e);
        }
      }
    }
    return buffer;
  }

  function createDriveCurve() {
    var samples = 256;
    var curve = new Float32Array(samples);
    for (var i = 0; i < samples; i++) {
      var x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
    }
    return curve;
  }

  function ensureGraph() {
    if (state.ctx) return true;
    var Ctor = getAudioContextCtor();
    if (!Ctor) {
      state.audioSupported = false;
      return false;
    }
    try {
      var ctx = new Ctor();
      state.ctx = ctx;

      var masterGain = ctx.createGain();
      masterGain.gain.value = MASTER_GAIN;
      masterGain.connect(ctx.destination);
      state.masterGain = masterGain;

      var preMaster = masterGain;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        try {
          var comp = ctx.createDynamicsCompressor();
          comp.threshold.value = -14;
          comp.knee.value = 18;
          comp.ratio.value = 4;
          comp.attack.value = 0.006;
          comp.release.value = 0.18;
          comp.connect(masterGain);
          state.compressor = comp;
          preMaster = comp;
        } catch (_) {
          preMaster = masterGain;
        }
      }

      var sfxGain = ctx.createGain();
      sfxGain.gain.value = state.soundEnabled ? SFX_GAIN : 0;
      sfxGain.connect(preMaster);
      state.sfxGain = sfxGain;

      var sfxBus = ctx.createGain();
      sfxBus.gain.value = 1;
      sfxBus.connect(sfxGain);
      state.sfxBus = sfxBus;

      var musicGain = ctx.createGain();
      musicGain.gain.value = state.musicEnabled && !state.hidden ? MUSIC_GAIN : 0;
      musicGain.connect(preMaster);
      state.musicGain = musicGain;

      var musicBus = ctx.createGain();
      musicBus.gain.value = 1;
      musicBus.connect(musicGain);
      state.musicBus = musicBus;

      var sceneBus = ctx.createGain();
      sceneBus.gain.value = 1;
      sceneBus.connect(musicBus);
      state.sceneBus = sceneBus;

      if (typeof ctx.createConvolver === 'function') {
        try {
          var convolver = ctx.createConvolver();
          convolver.buffer = createReverbImpulse(ctx);
          var reverbFilter = ctx.createBiquadFilter();
          reverbFilter.type = 'lowpass';
          reverbFilter.frequency.value = 2600;
          var reverbReturn = ctx.createGain();
          reverbReturn.gain.value = REVERB_WET;
          convolver.connect(reverbFilter);
          reverbFilter.connect(reverbReturn);
          reverbReturn.connect(preMaster);
          state.reverbNode = convolver;
          state.reverbReturn = reverbReturn;
        } catch (_) {
          state.reverbNode = null;
        }
      }

      state.whiteNoiseBuffer = createNoiseBuffer(ctx, false);
      state.pinkNoiseBuffer = createNoiseBuffer(ctx, true);
      state.driveCurve = createDriveCurve();
      return true;
    } catch (_) {
      state.ctx = null;
      state.audioSupported = false;
      return false;
    }
  }

  function bindVisibilityListener() {
    if (state.visibilityBound) return;
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    try {
      document.addEventListener('visibilitychange', onVisibilityChange);
      state.visibilityBound = true;
    } catch (_) {}
  }

  function disconnectNodes(nodes) {
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (!node) continue;
      try {
        if (typeof node.disconnect === 'function') node.disconnect();
      } catch (_) {}
    }
  }

  function createVoice(pool, bus, pan) {
    var ctx = state.ctx;
    if (!ctx || !bus) return null;

    if (state.reverbReturn && (state.reverbDucked || state.reverbReturn.gain.value < REVERB_WET)) {
      state.reverbDucked = false;
      rampGain(state.reverbReturn.gain, REVERB_WET, safeNow(ctx), 0.02);
    }

    if (pool === state.sfxVoices && pool.size >= MAX_SFX_VOICES) {
      var oldest = pool.values().next().value;
      if (oldest) oldest.forceStop(0.015);
    }

    var voiceGain = ctx.createGain();
    voiceGain.gain.value = 1;

    var outputNode = voiceGain;
    var panNode = null;
    var clampedPan = clamp(pan, -1, 1, 0);
    if (clampedPan !== 0 && typeof ctx.createStereoPanner === 'function') {
      try {
        panNode = ctx.createStereoPanner();
        panNode.pan.value = clampedPan;
        voiceGain.connect(panNode);
        panNode.connect(bus);
      } catch (_) {
        panNode = null;
        voiceGain.connect(bus);
      }
    } else {
      voiceGain.connect(bus);
    }

    var trackedNodes = [voiceGain];
    if (panNode) trackedNodes.push(panNode);
    var trackedSources = [];
    var cleanupTimer = null;
    var disposed = false;

    var voice = {
      ctx: ctx,
      out: outputNode,
      gainNode: voiceGain,
      maxEndTime: safeNow(ctx),
      track: function (node) {
        if (node) trackedNodes.push(node);
        return node;
      },
      trackSource: function (src, stopTime, startTime) {
        if (!src) return src;
        trackedNodes.push(src);
        trackedSources.push({
          src: src,
          stopTime: typeof stopTime === 'number' ? stopTime : 0,
          startTime: typeof startTime === 'number' ? startTime : safeNow(ctx)
        });
        if (typeof stopTime === 'number' && stopTime > voice.maxEndTime) {
          voice.maxEndTime = stopTime;
        }
        return src;
      },
      sendWet: function (node, amount) {
        if (!state.reverbNode || !node || !amount) return;
        try {
          // Wet send goes through voiceGain (for mute/stop) into reverb
          var wetGain = ctx.createGain();
          wetGain.gain.value = amount;
          voiceGain.connect(wetGain);
          wetGain.connect(state.reverbNode);
          trackedNodes.push(wetGain);
        } catch (_) {}
      },
      finalize: function () {
        if (disposed) return;
        var delayMs = Math.max(40, Math.ceil((voice.maxEndTime - safeNow(ctx) + 0.08) * 1000));
        if (cleanupTimer) clearTimeout(cleanupTimer);
        cleanupTimer = setTimeout(function () {
          voice.dispose();
        }, delayMs);
      },
      softStop: function (fadeSec, fadingSet) {
        if (disposed) return;
        pool.delete(voice);
        if (fadingSet) fadingSet.add(voice);
        if (cleanupTimer) {
          clearTimeout(cleanupTimer);
          cleanupTimer = null;
        }
        var now = safeNow(ctx);
        var fade = typeof fadeSec === 'number' && fadeSec > 0 ? fadeSec : 0.35;
        try {
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
          voiceGain.gain.linearRampToValueAtTime(0, now + fade);
        } catch (_) {}
        for (var i = 0; i < trackedSources.length; i++) {
          var entry = trackedSources[i];
          try {
            var targetStop = Math.max(entry.startTime + 0.005, now + fade + 0.005);
            if (!entry.stopTime || targetStop < entry.stopTime) {
              entry.src.stop(targetStop);
              entry.stopTime = targetStop;
            }
          } catch (_) {}
        }
        var waitSec = Math.min(Math.max(0.04, voice.maxEndTime - now + 0.06), fade + 0.05);
        cleanupTimer = setTimeout(function () {
          if (fadingSet) fadingSet.delete(voice);
          voice.dispose();
        }, Math.ceil(waitSec * 1000));
      },
      forceStop: function (fadeSec) {
        if (disposed) return;
        disposed = true;
        pool.delete(voice);
        state.fadingMusicVoices.delete(voice);
        if (cleanupTimer) {
          clearTimeout(cleanupTimer);
          cleanupTimer = null;
        }
        var now = safeNow(ctx);
        var fade = typeof fadeSec === 'number' ? fadeSec : 0.02;
        try {
          voiceGain.gain.cancelScheduledValues(now);
          voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
          voiceGain.gain.linearRampToValueAtTime(0, now + fade);
        } catch (_) {}
        for (var i = 0; i < trackedSources.length; i++) {
          var entry = trackedSources[i];
          try {
            var targetStop = Math.max(entry.startTime + 0.005, now + fade + 0.005);
            if (!entry.stopTime || targetStop < entry.stopTime) {
              entry.src.stop(targetStop);
              entry.stopTime = targetStop;
            }
          } catch (_) {}
        }
        setTimeout(function () {
          disconnectNodes(trackedNodes);
        }, Math.ceil((fade + 0.03) * 1000));
      },
      dispose: function () {
        if (disposed) return;
        disposed = true;
        pool.delete(voice);
        state.fadingMusicVoices.delete(voice);
        if (cleanupTimer) {
          clearTimeout(cleanupTimer);
          cleanupTimer = null;
        }
        disconnectNodes(trackedNodes);
      }
    };

    pool.add(voice);
    return voice;
  }

  function flushPool(pool, fadeSec) {
    var items = Array.from(pool);
    for (var i = 0; i < items.length; i++) {
      items[i].forceStop(fadeSec);
    }
    pool.clear();
  }

  function rampGain(gainParam, target, time, dur) {
    try {
      gainParam.cancelScheduledValues(time);
      gainParam.setValueAtTime(gainParam.value, time);
      gainParam.linearRampToValueAtTime(target, time + dur);
    } catch (_) {
      try {
        gainParam.value = target;
      } catch (__) {}
    }
  }

  // --- Acoustic Synthesis Building Blocks ---

  function playTone(voice, o) {
    var ctx = voice.ctx;
    var t0 = o.time;
    var dur = Math.max(0.02, o.dur || 0.2);
    var atk = Math.max(0.002, Math.min(o.attack || 0.008, dur * 0.6));
    var peak = Math.max(0.0002, o.gain || 0.2);

    var relStart = t0 + atk + (o.hold || 0);
    var relEnd = Math.max(relStart + 0.01, t0 + dur);
    var stopAt = Math.max(t0 + dur, relEnd) + 0.015;

    var osc = voice.trackSource(ctx.createOscillator(), stopAt, t0);
    osc.type = o.type || 'triangle';
    var f0 = Math.max(20, o.freq || 220);
    osc.frequency.setValueAtTime(f0, t0);
    if (o.freqEnd && o.freqEnd > 20) {
      if (o.linearPitch) {
        osc.frequency.linearRampToValueAtTime(o.freqEnd, t0 + (o.pitchDur || dur));
      } else {
        osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t0 + (o.pitchDur || dur));
      }
    }
    if (o.detune) {
      osc.detune.setValueAtTime(o.detune, t0);
    }

    var node = osc;
    if (o.filterFreq) {
      var flt = voice.track(ctx.createBiquadFilter());
      flt.type = o.filterType || 'lowpass';
      flt.Q.value = o.filterQ || 0.8;
      flt.frequency.setValueAtTime(Math.max(40, o.filterFreq), t0);
      if (o.filterEnd && o.filterEnd >= 40) {
        flt.frequency.exponentialRampToValueAtTime(o.filterEnd, t0 + (o.filterDur || dur));
      }
      node.connect(flt);
      node = flt;
    }

    if (o.drive && state.driveCurve && typeof ctx.createWaveShaper === 'function') {
      try {
        var shaper = voice.track(ctx.createWaveShaper());
        shaper.curve = state.driveCurve;
        node.connect(shaper);
        node = shaper;
      } catch (_) {}
    }

    var env = voice.track(ctx.createGain());
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + atk);
    if (o.hold && o.hold > 0) {
      env.gain.setValueAtTime(peak, t0 + atk + o.hold);
    }
    if (o.linearRelease) {
      env.gain.linearRampToValueAtTime(0.0001, relEnd);
    } else {
      env.gain.exponentialRampToValueAtTime(0.0001, relEnd);
    }

    node.connect(env);
    env.connect(voice.gainNode);

    if (o.vibratoRate && o.vibratoDepth) {
      var lfo = voice.trackSource(ctx.createOscillator(), stopAt + 0.005, t0);
      var lfoGain = voice.track(ctx.createGain());
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(o.vibratoRate, t0);
      lfoGain.gain.setValueAtTime(0.0001, t0);
      lfoGain.gain.linearRampToValueAtTime(o.vibratoDepth, t0 + Math.min(0.18, dur * 0.4));
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(stopAt);
    }

    osc.start(t0);
    osc.stop(stopAt);
  }

  function playNoise(voice, o) {
    var ctx = voice.ctx;
    var buf = o.white ? state.whiteNoiseBuffer : state.pinkNoiseBuffer;
    if (!buf) return;
    var t0 = o.time;
    var dur = Math.max(0.015, o.dur || 0.12);
    var atk = Math.max(0.002, Math.min(o.attack || 0.005, dur * 0.5));
    var peak = Math.max(0.0002, o.gain || 0.15);

    var src = voice.trackSource(ctx.createBufferSource(), t0 + dur + 0.015, t0);
    src.buffer = buf;
    src.loop = true;
    var offset = Math.random() * Math.max(0.1, buf.duration - 0.1);

    var node = src;
    if (o.filterFreq) {
      var flt = voice.track(ctx.createBiquadFilter());
      flt.type = o.filterType || 'bandpass';
      flt.Q.value = o.filterQ || 1.2;
      flt.frequency.setValueAtTime(Math.max(40, o.filterFreq), t0);
      if (o.filterEnd && o.filterEnd >= 40) {
        flt.frequency.exponentialRampToValueAtTime(o.filterEnd, t0 + (o.filterDur || dur));
      }
      node.connect(flt);
      node = flt;
    }

    var env = voice.track(ctx.createGain());
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    node.connect(env);
    env.connect(voice.gainNode);

    src.start(t0, offset);
    src.stop(t0 + dur + 0.015);
  }

  function playPluck(voice, freq, time, dur, gain, bright) {
    var f = jitter(freq, 0.003);
    var cutStart = Math.min(5400, f * (bright || 5.2));
    var cutEnd = Math.max(160, f * 1.35);
    // Warm body fundamental + soft string harmonic
    playTone(voice, {
      time: time,
      dur: dur,
      freq: f,
      type: 'sawtooth',
      attack: 0.003,
      gain: gain * 0.55,
      filterType: 'lowpass',
      filterFreq: cutStart,
      filterEnd: cutEnd,
      filterDur: Math.min(dur * 0.7, 0.24),
      filterQ: 1.1
    });
    playTone(voice, {
      time: time,
      dur: dur * 0.9,
      freq: f,
      type: 'triangle',
      detune: randRange(-4, 4),
      attack: 0.004,
      gain: gain * 0.55
    });
    // Subtle finger/plectrum transient
    playNoise(voice, {
      time: time,
      dur: 0.018,
      attack: 0.002,
      gain: gain * 0.28,
      filterType: 'bandpass',
      filterFreq: clamp(f * 3.2, 700, 3200, 1400),
      filterQ: 1.6
    });
  }

  function playHorn(voice, freq, time, dur, gain, gritty) {
    var f = jitter(freq, 0.0025);
    var atk = Math.min(0.11, dur * 0.28);
    playTone(voice, {
      time: time,
      dur: dur,
      freq: f,
      type: 'sawtooth',
      detune: -5,
      attack: atk,
      hold: Math.max(0, dur * 0.35),
      gain: gain * 0.48,
      filterType: 'lowpass',
      filterFreq: f * 1.4,
      filterEnd: Math.min(2400, f * (gritty ? 4.2 : 2.9)),
      filterDur: atk * 1.3,
      filterQ: 0.9,
      drive: Boolean(gritty),
      vibratoRate: dur > 0.35 ? 4.6 : 0,
      vibratoDepth: dur > 0.35 ? f * 0.006 : 0
    });
    playTone(voice, {
      time: time,
      dur: dur,
      freq: f,
      type: 'triangle',
      detune: 5,
      attack: atk,
      hold: Math.max(0, dur * 0.35),
      gain: gain * 0.45
    });
  }

  function playFlute(voice, freq, time, dur, gain) {
    var f = jitter(freq, 0.003);
    var atk = Math.min(0.085, dur * 0.25);
    playTone(voice, {
      time: time,
      dur: dur,
      freq: f,
      type: 'sine',
      attack: atk,
      hold: Math.max(0, dur * 0.35),
      gain: gain * 0.72,
      vibratoRate: 4.9,
      vibratoDepth: f * 0.008
    });
    playTone(voice, {
      time: time,
      dur: dur * 0.92,
      freq: f * 2,
      type: 'sine',
      attack: atk * 1.2,
      gain: gain * 0.12
    });
    // Soft breath chiff at note onset
    playNoise(voice, {
      time: time,
      dur: Math.min(0.09, dur * 0.35),
      attack: 0.018,
      gain: gain * 0.14,
      filterType: 'bandpass',
      filterFreq: clamp(f * 2.1, 800, 3400, 1600),
      filterQ: 2.2
    });
  }

  function playDrum(voice, time, freqStart, freqEnd, dur, gain, snap) {
    playTone(voice, {
      time: time,
      dur: dur,
      freq: jitter(freqStart, 0.04),
      freqEnd: freqEnd,
      pitchDur: dur * 0.55,
      type: 'sine',
      attack: 0.003,
      gain: gain
    });
    if (snap) {
      playNoise(voice, {
        time: time,
        dur: Math.min(0.075, dur * 0.5),
        attack: 0.002,
        gain: gain * snap,
        filterType: 'bandpass',
        filterFreq: jitter(380, 0.12),
        filterQ: 1.4
      });
    }
  }

  function playChime(voice, freq, time, dur, gain) {
    var ratios = [1, 2, 3.01];
    var weights = [0.65, 0.26, 0.11];
    for (var i = 0; i < ratios.length; i++) {
      playTone(voice, {
        time: time,
        dur: dur / (1 + i * 0.35),
        freq: freq * ratios[i],
        type: 'sine',
        attack: 0.004,
        gain: gain * weights[i]
      });
    }
  }

  function playMetal(voice, baseFreq, time, dur, gain) {
    var partials = [1, 1.53, 2.38];
    var weights = [0.5, 0.32, 0.18];
    for (var i = 0; i < partials.length; i++) {
      playTone(voice, {
        time: time,
        dur: dur * (1 - i * 0.2),
        freq: jitter(baseFreq * partials[i], 0.025),
        type: 'triangle',
        attack: 0.002,
        gain: gain * weights[i]
      });
    }
  }

  // --- Sound Cue Definitions (29 Cues) ---

  var CUE_COOLDOWN = {
    click: 0.035,
    move: 0.06,
    hoof: 0.06,
    trail: 0.06,
    fly: 0.08
  };

  var CUES = {
    click: function (v, t) {
      playNoise(v, {
        time: t,
        dur: 0.016,
        attack: 0.002,
        gain: 0.14,
        filterType: 'bandpass',
        filterFreq: jitter(1650, 0.08),
        filterQ: 2.2
      });
      playTone(v, {
        time: t,
        dur: 0.042,
        freq: jitter(540, 0.04),
        freqEnd: 310,
        pitchDur: 0.035,
        type: 'triangle',
        attack: 0.002,
        gain: 0.16
      });
    },

    open: function (v, t) {
      v.sendWet(v.out, 0.35);
      // Parchment brush + gentle lute fourth
      playNoise(v, {
        time: t,
        dur: 0.15,
        attack: 0.02,
        gain: 0.12,
        filterType: 'bandpass',
        filterFreq: 850,
        filterEnd: 2100,
        filterQ: 1.5
      });
      playPluck(v, midiToFreq(62), t + 0.015, 0.28, 0.16, 3.6); // D4
      playPluck(v, midiToFreq(69), t + 0.065, 0.34, 0.18, 4.0); // A4
    },

    turn: function (v, t) {
      v.sendWet(v.out, 0.5);
      playChime(v, midiToFreq(69), t, 0.42, 0.2);        // A4
      playChime(v, midiToFreq(76), t + 0.055, 0.5, 0.18); // E5
    },

    round: function (v, t) {
      v.sendWet(v.out, 0.65);
      playDrum(v, t, 118, 56, 0.28, 0.28, 0.45);
      playHorn(v, midiToFreq(50), t + 0.02, 0.56, 0.22, false); // D3
      playHorn(v, midiToFreq(57), t + 0.14, 0.68, 0.24, false); // A3
    },

    move: function (v, t) {
      v.sendWet(v.out, 0.2);
      var steps = [0, 0.095, 0.19];
      for (var i = 0; i < steps.length; i++) {
        var st = t + steps[i] + randRange(-0.006, 0.006);
        playDrum(v, st, 108 - i * 6, 52, 0.085, 0.22 - i * 0.02, 0.65);
        playNoise(v, {
          time: st,
          dur: 0.055,
          attack: 0.004,
          gain: 0.12,
          filterType: 'bandpass',
          filterFreq: jitter(420, 0.14),
          filterQ: 1.1
        });
      }
    },

    hoof: function (v, t) {
      v.sendWet(v.out, 0.25);
      var beats = [
        { dt: 0, f: 780, g: 0.24 },
        { dt: 0.082, f: 960, g: 0.2 },
        { dt: 0.168, f: 720, g: 0.26 }
      ];
      for (var i = 0; i < beats.length; i++) {
        var bt = t + beats[i].dt + randRange(-0.004, 0.004);
        playDrum(v, bt, 145, 72, 0.075, beats[i].g * 0.85, 0.5);
        playNoise(v, {
          time: bt,
          dur: 0.036,
          attack: 0.002,
          gain: beats[i].g * 0.75,
          filterType: 'bandpass',
          filterFreq: jitter(beats[i].f, 0.08),
          filterQ: 2.6
        });
      }
    },

    fly: function (v, t) {
      v.sendWet(v.out, 0.45);
      var flaps = [0, 0.17];
      for (var i = 0; i < flaps.length; i++) {
        var ft = t + flaps[i];
        playNoise(v, {
          time: ft,
          dur: 0.19,
          attack: 0.045,
          gain: 0.24 - i * 0.03,
          filterType: 'bandpass',
          filterFreq: 190,
          filterEnd: 520,
          filterDur: 0.09,
          filterQ: 0.9
        });
        playTone(v, {
          time: ft + 0.015,
          dur: 0.14,
          freq: 140,
          freqEnd: 78,
          type: 'sine',
          attack: 0.025,
          gain: 0.11
        });
      }
    },

    melee: function (v, t) {
      v.sendWet(v.out, 0.45);
      // Quick blade sweep into metallic clash & thud
      playNoise(v, {
        time: t,
        dur: 0.095,
        attack: 0.008,
        gain: 0.18,
        filterType: 'bandpass',
        filterFreq: 900,
        filterEnd: 2600,
        filterQ: 1.4
      });
      playMetal(v, 960, t + 0.035, 0.28, 0.24);
      playDrum(v, t + 0.035, 165, 58, 0.14, 0.3, 0.55);
    },

    arrow: function (v, t) {
      v.sendWet(v.out, 0.35);
      // Wooden bowstring release + feathered air streak
      playTone(v, {
        time: t,
        dur: 0.11,
        freq: jitter(210, 0.05),
        freqEnd: 112,
        pitchDur: 0.09,
        type: 'triangle',
        attack: 0.002,
        gain: 0.22
      });
      playNoise(v, {
        time: t + 0.01,
        dur: 0.18,
        attack: 0.012,
        gain: 0.19,
        filterType: 'bandpass',
        filterFreq: 2800,
        filterEnd: 1150,
        filterQ: 2.3
      });
    },

    magic: function (v, t) {
      v.sendWet(v.out, 0.75);
      playNoise(v, {
        time: t,
        dur: 0.34,
        attack: 0.06,
        gain: 0.12,
        filterType: 'bandpass',
        filterFreq: 1200,
        filterEnd: 3100,
        filterQ: 1.8
      });
      var notes = [62, 69, 72, 76]; // D4, A4, C5, E5
      for (var i = 0; i < notes.length; i++) {
        playChime(v, midiToFreq(notes[i]), t + i * 0.052, 0.44, 0.15);
      }
    },

    hit: function (v, t) {
      v.sendWet(v.out, 0.3);
      playDrum(v, t, 148, 46, 0.18, 0.36, 0.7);
      playNoise(v, {
        time: t,
        dur: 0.11,
        attack: 0.003,
        gain: 0.26,
        filterType: 'bandpass',
        filterFreq: jitter(740, 0.1),
        filterEnd: 260,
        filterQ: 1.1
      });
    },

    death: function (v, t) {
      v.sendWet(v.out, 0.7);
      playDrum(v, t, 108, 42, 0.36, 0.32, 0.4);
      playHorn(v, midiToFreq(57), t + 0.03, 0.34, 0.2, false); // A3
      playHorn(v, midiToFreq(50), t + 0.22, 0.56, 0.22, false); // D3
      playNoise(v, {
        time: t + 0.08,
        dur: 0.52,
        attack: 0.06,
        gain: 0.09,
        filterType: 'lowpass',
        filterFreq: 950,
        filterEnd: 240,
        filterQ: 0.7
      });
    },

    wait: function (v, t) {
      v.sendWet(v.out, 0.4);
      playTone(v, {
        time: t,
        dur: 0.055,
        freq: 660,
        freqEnd: 520,
        type: 'sine',
        attack: 0.003,
        gain: 0.12
      });
      playPluck(v, midiToFreq(69), t + 0.02, 0.26, 0.17, 3.2); // A4
      playPluck(v, midiToFreq(65), t + 0.1, 0.3, 0.15, 2.8);   // F4
    },

    defend: function (v, t) {
      v.sendWet(v.out, 0.4);
      // Solid oak & iron shield brace
      playDrum(v, t, 165, 82, 0.16, 0.28, 0.55);
      playMetal(v, 540, t + 0.012, 0.28, 0.22);
      playPluck(v, midiToFreq(50), t + 0.02, 0.24, 0.14, 2.5);
    },

    bolt: function (v, t) {
      v.sendWet(v.out, 0.65);
      playNoise(v, {
        time: t,
        dur: 0.18,
        white: true,
        attack: 0.003,
        gain: 0.22,
        filterType: 'bandpass',
        filterFreq: 3400,
        filterEnd: 950,
        filterQ: 1.9
      });
      playTone(v, {
        time: t,
        dur: 0.28,
        freq: 880,
        freqEnd: 210,
        pitchDur: 0.22,
        type: 'sawtooth',
        attack: 0.004,
        gain: 0.22,
        filterType: 'lowpass',
        filterFreq: 2600,
        filterEnd: 480,
        drive: true
      });
      playDrum(v, t + 0.02, 130, 52, 0.2, 0.26, 0.3);
    },

    mend: function (v, t) {
      v.sendWet(v.out, 0.8);
      var chord = [62, 66, 69, 74]; // D4, F#4, A4, D5
      for (var i = 0; i < chord.length; i++) {
        var f = midiToFreq(chord[i]);
        playPluck(v, f, t + i * 0.07, 0.55, 0.15, 4.2);
        playChime(v, f * 2, t + i * 0.07 + 0.02, 0.5, 0.09);
      }
      playFlute(v, midiToFreq(74), t + 0.12, 0.55, 0.12);
    },

    fury: function (v, t) {
      v.sendWet(v.out, 0.55);
      playDrum(v, t, 142, 55, 0.22, 0.32, 0.75);
      playHorn(v, midiToFreq(50), t, 0.34, 0.22, true);       // D3
      playHorn(v, midiToFreq(57), t + 0.09, 0.44, 0.24, true); // A3
      playHorn(v, midiToFreq(62), t + 0.18, 0.42, 0.18, true); // D4
    },

    ward: function (v, t) {
      v.sendWet(v.out, 0.85);
      var freqs = [midiToFreq(62), midiToFreq(69), midiToFreq(76)]; // D4, A4, E5
      for (var i = 0; i < freqs.length; i++) {
        playTone(v, {
          time: t + i * 0.03,
          dur: 0.62,
          freq: freqs[i],
          type: 'triangle',
          attack: 0.09,
          hold: 0.18,
          gain: 0.13,
          filterType: 'lowpass',
          filterFreq: 700,
          filterEnd: 1900,
          filterDur: 0.28
        });
        playChime(v, freqs[i], t + i * 0.04, 0.58, 0.11);
      }
    },

    victory: function (v, t) {
      v.sendWet(v.out, 0.85);
      var phrase = [
        { m: 62, dt: 0.00, d: 0.28, g: 0.22 }, // D4
        { m: 69, dt: 0.18, d: 0.28, g: 0.22 }, // A4
        { m: 66, dt: 0.36, d: 0.26, g: 0.20 }, // F#4
        { m: 69, dt: 0.54, d: 0.26, g: 0.22 }, // A4
        { m: 74, dt: 0.74, d: 1.05, g: 0.26 }  // D5
      ];
      for (var i = 0; i < phrase.length; i++) {
        var n = phrase[i];
        playHorn(v, midiToFreq(n.m), t + n.dt, n.d, n.g, false);
        playPluck(v, midiToFreq(n.m), t + n.dt, n.d + 0.2, n.g * 0.65, 4.5);
      }
      // Warm bass fifth + final shimmer
      playHorn(v, midiToFreq(50), t + 0.74, 1.05, 0.2, false);
      playDrum(v, t, 128, 56, 0.24, 0.25, 0.5);
      playDrum(v, t + 0.74, 134, 54, 0.32, 0.28, 0.5);
      playChime(v, midiToFreq(86), t + 0.76, 0.95, 0.12);
    },

    defeat: function (v, t) {
      v.sendWet(v.out, 0.85);
      // Somber descending D minor lament
      playHorn(v, midiToFreq(50), t, 1.75, 0.18, false); // Low D3 drone
      var notes = [
        { m: 69, dt: 0.00, d: 0.42 }, // A4
        { m: 65, dt: 0.38, d: 0.42 }, // F4
        { m: 64, dt: 0.76, d: 0.42 }, // E4
        { m: 62, dt: 1.14, d: 0.78 }  // D4
      ];
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        playFlute(v, midiToFreq(n.m), t + n.dt, n.d, 0.16);
        playPluck(v, midiToFreq(n.m - 12), t + n.dt, n.d + 0.2, 0.14, 2.8);
      }
      playDrum(v, t, 98, 42, 0.4, 0.24, 0.3);
    },

    build: function (v, t) {
      v.sendWet(v.out, 0.35);
      var hits = [0, 0.165];
      for (var i = 0; i < hits.length; i++) {
        var ht = t + hits[i];
        playDrum(v, ht, 155, 68, 0.14, 0.26, 0.65);
        playMetal(v, 720 + i * 110, ht, 0.18, 0.18);
      }
    },

    recruit: function (v, t) {
      v.sendWet(v.out, 0.5);
      playDrum(v, t, 132, 62, 0.14, 0.22, 0.65);
      playDrum(v, t + 0.095, 138, 64, 0.16, 0.25, 0.65);
      playHorn(v, midiToFreq(62), t + 0.04, 0.24, 0.18, false); // D4
      playHorn(v, midiToFreq(69), t + 0.16, 0.38, 0.21, false); // A4
      playChime(v, midiToFreq(74), t + 0.18, 0.38, 0.1);
    },

    treasure: function (v, t) {
      v.sendWet(v.out, 0.6);
      // Coin shimmer + bright D major chest chime
      playMetal(v, 1480, t, 0.15, 0.14);
      playMetal(v, 1960, t + 0.045, 0.18, 0.12);
      var notes = [74, 78, 81, 86]; // D5, F#5, A5, D6
      for (var i = 0; i < notes.length; i++) {
        playChime(v, midiToFreq(notes[i]), t + 0.03 + i * 0.055, 0.38 + i * 0.04, 0.13);
      }
      playPluck(v, midiToFreq(62), t + 0.02, 0.34, 0.15, 4.2); // D4
    },

    mine: function (v, t) {
      v.sendWet(v.out, 0.45);
      // Banner stake planted in stone/earth + iron ring + confirming fifth
      playDrum(v, t, 148, 54, 0.16, 0.28, 0.6);
      playMetal(v, 860, t + 0.02, 0.24, 0.18);
      playPluck(v, midiToFreq(62), t + 0.07, 0.28, 0.15, 3.6); // D4
      playChime(v, midiToFreq(69), t + 0.14, 0.4, 0.14);       // A4
    },

    visit: function (v, t) {
      v.sendWet(v.out, 0.65);
      // Warm town gate bell & welcoming lute chord
      playChime(v, midiToFreq(67), t, 0.52, 0.18);        // G4
      playChime(v, midiToFreq(74), t + 0.085, 0.58, 0.16); // D5
      var chord = [60, 64, 67]; // C4, E4, G4
      for (var i = 0; i < chord.length; i++) {
        playPluck(v, midiToFreq(chord[i]), t + 0.025 + i * 0.045, 0.38, 0.13, 3.3);
      }
    },

    dawn: function (v, t) {
      v.sendWet(v.out, 0.75);
      // Soft morning breeze + rising flute fifth + sunlit chime
      playNoise(v, {
        time: t,
        dur: 0.42,
        attack: 0.08,
        gain: 0.08,
        filterType: 'bandpass',
        filterFreq: 520,
        filterEnd: 1450,
        filterQ: 1.3
      });
      playFlute(v, midiToFreq(62), t + 0.04, 0.42, 0.14); // D4
      playFlute(v, midiToFreq(69), t + 0.18, 0.58, 0.16); // A4
      playChime(v, midiToFreq(81), t + 0.24, 0.62, 0.1);  // A5
      playChime(v, midiToFreq(86), t + 0.34, 0.68, 0.09); // D6
    },

    encounter: function (v, t) {
      v.sendWet(v.out, 0.65);
      // War drum + blade draw + urgent brass warning
      playDrum(v, t, 128, 46, 0.32, 0.34, 0.7);
      playNoise(v, {
        time: t + 0.02,
        dur: 0.14,
        attack: 0.01,
        gain: 0.16,
        filterType: 'bandpass',
        filterFreq: 800,
        filterEnd: 2800,
        filterQ: 1.5
      });
      playMetal(v, 1080, t + 0.06, 0.26, 0.16);
      playHorn(v, midiToFreq(50), t + 0.02, 0.45, 0.22, true); // D3
      playHorn(v, midiToFreq(57), t + 0.14, 0.54, 0.24, true); // A3
      playHorn(v, midiToFreq(65), t + 0.28, 0.48, 0.18, true); // F4
    },

    trail: function (v, t) {
      v.sendWet(v.out, 0.18);
      // Soft hoof-on-grass turf step
      var steps = [
        { dt: 0, f: 560, g: 0.13 },
        { dt: 0.085, f: 490, g: 0.095 }
      ];
      for (var i = 0; i < steps.length; i++) {
        var st = t + steps[i].dt + randRange(-0.004, 0.004);
        playDrum(v, st, 116 - i * 8, 56, 0.065, steps[i].g, 0.25);
        playNoise(v, {
          time: st,
          dur: 0.072,
          attack: 0.008,
          gain: steps[i].g * 0.85,
          filterType: 'bandpass',
          filterFreq: jitter(steps[i].f, 0.12),
          filterEnd: 320,
          filterQ: 0.9
        });
      }
    },

    level: function (v, t) {
      v.sendWet(v.out, 0.8);
      // Noble relic discovery arpeggio + warm heroic horn fifth
      var notes = [62, 66, 69, 74, 81]; // D4, F#4, A4, D5, A5
      for (var i = 0; i < notes.length; i++) {
        var f = midiToFreq(notes[i]);
        playPluck(v, f, t + i * 0.058, 0.48, 0.14, 4.4);
        playChime(v, f, t + i * 0.058 + 0.015, 0.52, 0.11);
      }
      playHorn(v, midiToFreq(50), t + 0.08, 0.65, 0.16, false); // D3
      playHorn(v, midiToFreq(62), t + 0.22, 0.72, 0.18, false); // D4
      playChime(v, midiToFreq(86), t + 0.29, 0.78, 0.12);       // D6
    }
  };

  // --- Original Medieval Fantasy Score (D Dorian / Aeolian, 74 BPM) ---
  // 16 bars (128 eighth-note steps), 3 orchestration cycles for ~2.5 min non-fatiguing arc

  var STEP_SEC = 60 / 74 / 2; // ~0.4054s per 8th note

  // Bass / drone notes (MIDI) per bar (16 bars total, 8 steps per bar)
  var SCORE_BASS = [
    // Section A: Mist & Banners (Dm - C - Bb/G - Dm)
    38, 38, 43, 38,
    // Section B: The March (Dm - C - G/B - Am)
    38, 36, 43, 45,
    // Section C: Watchfire (F - C - Gm/Bb - A)
    41, 36, 46, 45,
    // Section D: Quiet Resolve (Dm - C - G - Dm)
    38, 36, 43, 38
  ];

  // Lute arpeggio chords per bar (4-note patterns cycling gently)
  var SCORE_CHORDS = [
    // A
    [50, 57, 62, 65],
    [50, 57, 62, 64],
    [48, 55, 60, 64],
    [50, 57, 62, 65],
    // B
    [50, 57, 62, 65],
    [48, 55, 60, 64],
    [47, 55, 59, 62],
    [45, 52, 57, 60],
    // C
    [53, 57, 60, 65],
    [48, 55, 60, 64],
    [46, 55, 58, 62],
    [45, 52, 57, 64],
    // D
    [50, 57, 62, 65],
    [48, 55, 60, 64],
    [47, 55, 59, 62],
    [50, 57, 62, 65]
  ];

  // Flute melody events: [stepIn128, midi, stepsDuration]
  var FLUTE_EVENTS = {
    // Section A: gentle entrance in bars 3-4
    16: [72, 3], 19: [71, 2], 21: [69, 3],
    24: [69, 6],
    // Section B: lyrical D Dorian theme
    32: [69, 2], 34: [67, 2], 36: [65, 2], 38: [64, 2],
    40: [62, 4], 44: [64, 2], 46: [67, 2],
    48: [69, 3], 51: [71, 1], 52: [72, 2], 54: [71, 2],
    56: [69, 6],
    // Section C: warm reflective response
    64: [74, 3], 67: [72, 1], 68: [69, 4],
    72: [67, 4], 76: [69, 2], 78: [72, 2],
    80: [70, 3], 83: [69, 1], 84: [67, 4],
    88: [69, 5],
    // Section D: quiet homeward cadence
    96:  [69, 2], 98:  [67, 2], 100: [65, 2], 102: [64, 2],
    104: [67, 3], 107: [65, 1], 108: [64, 4],
    112: [62, 3], 115: [64, 1], 116: [65, 2], 118: [64, 2],
    120: [62, 6]
  };

  function ensureSceneBus() {
    if (!state.ctx || !state.musicBus) return null;
    if (!state.sceneBus) {
      var sb = state.ctx.createGain();
      sb.gain.value = 1;
      sb.connect(state.musicBus);
      state.sceneBus = sb;
    }
    return state.sceneBus;
  }

  function createMusicVoice(wetAmount) {
    if (!state.ctx || !state.musicBus || !state.musicEnabled || state.hidden) return null;
    var bus = ensureSceneBus();
    if (!bus) return null;
    var v = createVoice(state.musicVoices, bus, 0);
    if (!v) return null;
    v.sendWet(v.out, wetAmount);
    return v;
  }

  function scheduleBattleStep(stepIndex, cycleIndex, time) {
    var bar = Math.floor(stepIndex / 8);
    var beatStep = stepIndex % 8;
    // Breathing pause on the very last 2 steps of bar 16
    if (bar === 15 && beatStep >= 6) return;

    var v = createMusicVoice(0.55);
    if (!v) return;

    var chord = SCORE_CHORDS[bar];
    var bassMidi = SCORE_BASS[bar];
    var mode = cycleIndex % 3; // 0: chamber, 1: ornamented, 2: intimate lute/breath
    var humanTime = time + randRange(-0.008, 0.008);

    // 1. Warm bowed viol / low drone on bar downbeat
    if (beatStep === 0) {
      playTone(v, {
        time: humanTime,
        dur: STEP_SEC * 7.2,
        freq: midiToFreq(bassMidi),
        type: 'triangle',
        attack: 0.24,
        hold: STEP_SEC * 3.5,
        gain: 0.2,
        filterType: 'lowpass',
        filterFreq: 380
      });
      // Soft fifth support in Section B & D
      if (bar >= 4 && bar <= 15 && bar % 2 === 0) {
        playTone(v, {
          time: humanTime + 0.04,
          dur: STEP_SEC * 6.0,
          freq: midiToFreq(bassMidi + 7),
          type: 'sine',
          attack: 0.3,
          gain: 0.08
        });
      }
    }

    // 2. Subtle frame drum heartbeat in Section B and D (cycle 0 & 1)
    if (mode !== 2 && ((bar >= 4 && bar <= 7) || (bar >= 12 && bar <= 14))) {
      if (beatStep === 0) {
        playDrum(v, humanTime, 92, 48, 0.24, 0.14, 0.25);
      } else if (beatStep === 5 && bar % 2 === 1) {
        playDrum(v, humanTime, 108, 56, 0.14, 0.08, 0.2);
      }
    }

    // 3. Lute fingerpicking pattern (varied by bar & step so it breathes)
    var luteMap = [0, -1, 1, 2, 3, -1, 2, 1];
    if (bar % 4 === 3) luteMap = [0, 1, 2, 3, -1, 2, -1, -1];
    var chordIdx = luteMap[beatStep];
    if (chordIdx >= 0 && chord[chordIdx]) {
      var luteMidi = chord[chordIdx];
      if (mode === 1 && beatStep === 4 && bar % 2 === 1) {
        luteMidi += 12; // delicate octave harmonic in cycle 1
      }
      var luteGain = (beatStep === 0 ? 0.16 : 0.12) * randRange(0.88, 1.12);
      playPluck(v, midiToFreq(luteMidi), humanTime, STEP_SEC * 2.4, luteGain, 3.3);
    }

    // 4. Wooden flute melody (plays in cycle 0 & 1; rests in cycle 2 Section A/B for breathing room)
    var fluteNote = FLUTE_EVENTS[stepIndex];
    if (fluteNote && !(mode === 2 && bar < 8)) {
      var fMidi = fluteNote[0];
      var fDur = fluteNote[1] * STEP_SEC * 0.96;
      var fGain = 0.16 * randRange(0.9, 1.08);
      playFlute(v, midiToFreq(fMidi), humanTime, fDur, fGain);
      // Gentle chime shimmer on section peaks
      if (mode === 1 && (stepIndex === 32 || stepIndex === 64 || stepIndex === 120)) {
        playChime(v, midiToFreq(fMidi + 12), humanTime + 0.03, STEP_SEC * 3.5, 0.05);
      }
    }

    v.finalize();
  }

  // --- Overworld Exploration Score (G Mixolydian, 64 BPM) ---
  // 16 bars (128 eighth-note steps), understated open-horizon atmosphere

  var WORLD_STEP_SEC = 60 / 64 / 2; // 0.46875s per 8th note

  var WORLD_BASS = [
    // A: Open Horizon (G - D/F# - C/E - G)
    43, 42, 40, 43,
    // B: Rolling Hills (Em - C - D - G)
    40, 36, 38, 43,
    // C: Ancient Stones (F - C - Am - D)
    41, 36, 45, 38,
    // D: Distant Banners (C - G/B - D - G)
    36, 47, 38, 43
  ];

  var WORLD_CHORDS = [
    [55, 62, 67, 71], [54, 62, 66, 69], [52, 60, 64, 67], [55, 62, 67, 71],
    [52, 59, 64, 67], [48, 55, 60, 64], [50, 57, 62, 66], [55, 62, 67, 71],
    [53, 60, 65, 69], [48, 55, 60, 64], [45, 52, 57, 60], [50, 57, 62, 67],
    [48, 55, 60, 64], [47, 55, 62, 67], [50, 57, 62, 66], [55, 62, 67, 71]
  ];

  var WORLD_FLUTE = {
    16: [74, 3], 19: [71, 2], 21: [69, 3], 24: [67, 6],
    32: [71, 2], 34: [72, 2], 36: [74, 4],
    40: [72, 2], 42: [71, 2], 44: [69, 4],
    48: [67, 3], 51: [69, 1], 52: [71, 4], 56: [67, 6],
    64: [77, 3], 67: [76, 1], 68: [72, 4],
    72: [71, 3], 75: [69, 1], 76: [67, 4],
    80: [69, 2], 82: [72, 2], 84: [71, 4], 88: [69, 5],
    96: [72, 2], 98: [74, 2], 100: [76, 4],
    104: [74, 3], 107: [71, 1], 108: [69, 4],
    112: [67, 3], 115: [69, 1], 116: [71, 2], 118: [69, 2], 120: [67, 6]
  };

  function scheduleWorldStep(stepIndex, cycleIndex, time) {
    var bar = Math.floor(stepIndex / 8);
    var beatStep = stepIndex % 8;
    if (bar === 15 && beatStep >= 6) return;

    var v = createMusicVoice(0.68);
    if (!v) return;

    var chord = WORLD_CHORDS[bar];
    var bassMidi = WORLD_BASS[bar];
    var mode = cycleIndex % 3;
    var humanTime = time + randRange(-0.008, 0.008);

    // 1. Airy low pastoral pad
    if (beatStep === 0) {
      playTone(v, {
        time: humanTime,
        dur: WORLD_STEP_SEC * 7.4,
        freq: midiToFreq(bassMidi),
        type: 'sine',
        attack: 0.36,
        hold: WORLD_STEP_SEC * 3.4,
        gain: 0.16
      });
      if (bar % 2 === 0) {
        playTone(v, {
          time: humanTime + 0.06,
          dur: WORLD_STEP_SEC * 6.5,
          freq: midiToFreq(bassMidi + 12),
          type: 'triangle',
          attack: 0.42,
          gain: 0.06,
          filterType: 'lowpass',
          filterFreq: 310
        });
      }
    }

    // 2. Spacious harp-like lute pattern (no martial percussion)
    var harpMap = bar % 2 === 0 ? [0, -1, 1, -1, 2, 3, -1, 1] : [0, -1, 2, -1, 3, -1, 1, -1];
    var chordIdx = harpMap[beatStep];
    if (chordIdx >= 0 && chord[chordIdx]) {
      var harpMidi = chord[chordIdx];
      if (mode === 1 && beatStep === 4 && bar % 2 === 0) harpMidi += 12;
      var harpGain = (beatStep === 0 ? 0.12 : 0.09) * randRange(0.88, 1.1);
      playPluck(v, midiToFreq(harpMidi), humanTime, WORLD_STEP_SEC * 2.9, harpGain, 2.7);
    }

    // 3. Lyrical open-air flute
    var fluteNote = WORLD_FLUTE[stepIndex];
    if (fluteNote && !(mode === 2 && (bar < 4 || (bar >= 8 && bar < 12)))) {
      var fDur = fluteNote[1] * WORLD_STEP_SEC * 0.96;
      playFlute(v, midiToFreq(fluteNote[0]), humanTime, fDur, 0.13 * randRange(0.9, 1.08));
      if (mode !== 0 && (stepIndex === 32 || stepIndex === 64 || stepIndex === 120)) {
        playChime(v, midiToFreq(fluteNote[0] + 12), humanTime + 0.04, WORLD_STEP_SEC * 3.8, 0.045);
      }
    }

    v.finalize();
  }

  // --- Town / Haven Score (C Major 3/4 Waltz, 66 BPM) ---
  // 16 bars * 6 eighth-note steps (96 steps), warm hearthside chamber atmosphere

  var TOWN_STEP_SEC = 60 / 66 / 2; // ~0.4545s per 8th note

  var TOWN_BASS = [
    // A: Cobblestone Courtyard (C - G/B - Am - Em)
    48, 47, 45, 40,
    // B: Market & Lanterns (F - C/E - Dm - G)
    41, 40, 38, 43,
    // C: Hearth & Tavern (Am - F - C - G)
    45, 41, 48, 43,
    // D: Evening Watch (F - G - C - C)
    41, 43, 48, 48
  ];

  var TOWN_CHORDS = [
    [48, 55, 60, 64], [47, 55, 59, 62], [45, 52, 57, 60], [52, 59, 64, 67],
    [53, 57, 60, 65], [52, 55, 60, 64], [50, 57, 62, 65], [55, 59, 62, 67],
    [45, 52, 57, 60], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67],
    [53, 57, 60, 65], [55, 59, 62, 67], [48, 55, 60, 64], [48, 55, 60, 67]
  ];

  var TOWN_FLUTE = {
    12: [69, 3], 15: [72, 2], 17: [71, 1], 18: [67, 5],
    24: [69, 2], 26: [72, 2], 28: [74, 2],
    30: [76, 3], 33: [74, 1], 34: [72, 2],
    36: [69, 3], 39: [65, 2], 41: [69, 1], 42: [67, 5],
    48: [72, 2], 50: [71, 1], 51: [69, 3],
    54: [74, 3], 57: [72, 2], 59: [71, 1],
    60: [67, 4], 64: [64, 2], 66: [67, 4],
    72: [69, 2], 74: [72, 2], 76: [74, 2],
    78: [71, 3], 81: [74, 2], 83: [72, 1], 84: [72, 5]
  };

  function scheduleTownStep(stepIndex, cycleIndex, time) {
    var bar = Math.floor(stepIndex / 6);
    var beatStep = stepIndex % 6;
    if (bar === 15 && beatStep >= 4) return;

    var v = createMusicVoice(0.62);
    if (!v) return;

    var chord = TOWN_CHORDS[bar];
    var bassMidi = TOWN_BASS[bar];
    var mode = cycleIndex % 3;
    var humanTime = time + randRange(-0.007, 0.007);

    // 1. Warm hearthside low string pad on bar downbeat
    if (beatStep === 0) {
      playTone(v, {
        time: humanTime,
        dur: TOWN_STEP_SEC * 5.4,
        freq: midiToFreq(bassMidi),
        type: 'sine',
        attack: 0.26,
        hold: TOWN_STEP_SEC * 2.2,
        gain: 0.14
      });
    }

    // 2. Intimate 3/4 chamber lute waltz
    var waltzMap = bar % 4 === 3 ? [0, 1, 2, -1, 3, 2] : [0, -1, 1, 2, 3, -1];
    var chordIdx = waltzMap[beatStep];
    if (chordIdx >= 0 && chord[chordIdx]) {
      var luteMidi = chord[chordIdx];
      if (mode === 1 && beatStep === 4 && bar % 2 === 1) luteMidi += 12;
      var luteGain = (beatStep === 0 ? 0.13 : 0.1) * randRange(0.9, 1.1);
      playPluck(v, midiToFreq(luteMidi), humanTime, TOWN_STEP_SEC * 2.3, luteGain, 2.9);
    }

    // 3. Gentle chamber recorder & subtle bell accent
    var fluteNote = TOWN_FLUTE[stepIndex];
    if (fluteNote && !(mode === 2 && bar < 6)) {
      var fDur = fluteNote[1] * TOWN_STEP_SEC * 0.94;
      playFlute(v, midiToFreq(fluteNote[0]), humanTime, fDur, 0.125 * randRange(0.9, 1.08));
      if (mode !== 2 && (stepIndex === 12 || stepIndex === 30 || stepIndex === 54 || stepIndex === 84)) {
        playChime(v, midiToFreq(fluteNote[0] + 12), humanTime + 0.03, TOWN_STEP_SEC * 3.0, 0.045);
      }
    }

    v.finalize();
  }

  var SCENES = {
    battle: {
      stepSec: STEP_SEC,
      cycleSteps: 128,
      scheduleStep: scheduleBattleStep
    },
    world: {
      stepSec: WORLD_STEP_SEC,
      cycleSteps: 128,
      scheduleStep: scheduleWorldStep
    },
    town: {
      stepSec: TOWN_STEP_SEC,
      cycleSteps: 96,
      scheduleStep: scheduleTownStep
    }
  };

  function runMusicScheduler() {
    if (!state.musicPlaying || !state.ctx || !state.musicEnabled || state.hidden) return;
    if (state.ctx.state && state.ctx.state !== 'running') return;

    var sceneCfg = SCENES[state.scene] || SCENES.battle;
    var now = safeNow(state.ctx);
    if (state.nextStepTime < now - 0.5) {
      state.nextStepTime = now + 0.05;
    }

    while (state.nextStepTime < now + SCHEDULE_AHEAD_SEC) {
      try {
        sceneCfg.scheduleStep(state.musicStep, state.musicCycle, state.nextStepTime);
      } catch (_) {}
      state.nextStepTime += sceneCfg.stepSec;
      state.musicStep += 1;
      if (state.musicStep >= sceneCfg.cycleSteps) {
        state.musicStep = 0;
        state.musicCycle += 1;
      }
    }
  }

  function crossfadeScene() {
    if (!state.ctx || !state.musicBus) return;
    var now = safeNow(state.ctx);
    var fadeOutSec = 0.42;
    var fadeInSec = 0.35;

    if (state.fadingMusicVoices.size > 12) {
      var excess = Array.from(state.fadingMusicVoices).slice(0, state.fadingMusicVoices.size - 8);
      for (var e = 0; e < excess.length; e++) {
        excess[e].forceStop(0.02);
      }
    }

    var outgoing = Array.from(state.musicVoices);
    for (var i = 0; i < outgoing.length; i++) {
      outgoing[i].softStop(fadeOutSec, state.fadingMusicVoices);
    }

    var oldBus = state.sceneBus;
    var newBus = state.ctx.createGain();
    newBus.gain.setValueAtTime(0.0001, now);
    newBus.gain.linearRampToValueAtTime(1, now + fadeInSec);
    newBus.connect(state.musicBus);
    state.sceneBus = newBus;

    if (oldBus) {
      rampGain(oldBus.gain, 0, now, fadeOutSec);
      setTimeout(function () {
        disconnectNodes([oldBus]);
      }, Math.ceil((fadeOutSec + 0.06) * 1000));
    }

    state.musicStep = 0;
    state.musicCycle = 0;
    state.nextStepTime = now + 0.1;
    runMusicScheduler();
  }

  function startMusic() {
    if (!state.unlocked || !state.musicEnabled || state.hidden) return;
    if (!state.ctx || !state.musicBus) return;
    var sb = ensureSceneBus();
    if (sb) {
      rampGain(sb.gain, 1, safeNow(state.ctx), 0.02);
    }
    if (state.musicGain) {
      rampGain(state.musicGain.gain, MUSIC_GAIN, safeNow(state.ctx), 0.25);
    }
    if (state.musicPlaying) return;
    state.musicPlaying = true;
    state.nextStepTime = safeNow(state.ctx) + 0.06;
    if (state.musicTimer) clearInterval(state.musicTimer);
    state.musicTimer = setInterval(runMusicScheduler, SCHEDULER_INTERVAL_MS);
    runMusicScheduler();
  }

  function stopMusic(immediate) {
    state.musicPlaying = false;
    if (state.musicTimer) {
      clearInterval(state.musicTimer);
      state.musicTimer = null;
    }
    if (state.ctx && state.musicGain) {
      rampGain(state.musicGain.gain, 0, safeNow(state.ctx), immediate ? 0.015 : 0.04);
    }
    flushPool(state.musicVoices, immediate ? 0.015 : 0.03);
    flushPool(state.fadingMusicVoices, immediate ? 0.015 : 0.03);
  }

  function stopSfx() {
    flushPool(state.sfxVoices, 0.018);
  }

  function isHidden() {
    if (typeof document !== 'undefined' && typeof document.hidden === 'boolean') {
      state.hidden = document.hidden;
    }
    return state.hidden;
  }

  function resumeAndMaybeStartMusic() {
    var ctx = state.ctx;
    if (!ctx || isHidden() || !state.unlocked) return;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var res = ctx.resume();
        if (res && typeof res.then === 'function') {
          res.then(function () {
            if (state.musicEnabled && !isHidden()) startMusic();
          }).catch(function () {});
        }
      } catch (_) {}
    } else if (state.musicEnabled) {
      startMusic();
    }
  }

  function onVisibilityChange() {
    if (!state.ctx) {
      isHidden();
      return;
    }
    if (isHidden()) {
      stopMusic(true);
      stopSfx();
    } else if (state.unlocked) {
      resumeAndMaybeStartMusic();
    }
  }

  // --- Public API ---

  function unlock() {
    try {
      bindVisibilityListener();
      isHidden();
      if (!state.audioSupported) return;
      if (!ensureGraph()) return;
      state.unlocked = true;

      var ctx = state.ctx;
      if (state.sfxGain) {
        rampGain(state.sfxGain.gain, state.soundEnabled ? SFX_GAIN : 0, safeNow(ctx), 0.015);
      }

      resumeAndMaybeStartMusic();
    } catch (_) {}
  }

  function setSound(enabled) {
    try {
      state.soundEnabled = Boolean(enabled);
      if (!state.ctx || !state.sfxGain) return;
      var now = safeNow(state.ctx);
      if (!state.soundEnabled) {
        rampGain(state.sfxGain.gain, 0, now, 0.012);
        stopSfx();
      } else {
        rampGain(state.sfxGain.gain, SFX_GAIN, now, 0.015);
      }
    } catch (_) {}
  }

  function setMusic(enabled) {
    try {
      state.musicEnabled = Boolean(enabled);
      if (!state.ctx) return;
      if (!state.musicEnabled) {
        stopMusic(true);
      } else if (state.unlocked && !isHidden()) {
        resumeAndMaybeStartMusic();
      }
    } catch (_) {}
  }

  function normalizeScene(scene) {
    if (scene === 'world' || scene === 'town' || scene === 'battle') return scene;
    return 'battle';
  }

  function setScene(scene) {
    try {
      var nextScene = normalizeScene(scene);
      if (nextScene === state.scene) return;
      state.scene = nextScene;

      if (state.musicPlaying && state.ctx && state.musicEnabled && !state.hidden &&
          (!state.ctx.state || state.ctx.state === 'running')) {
        crossfadeScene();
      } else {
        state.musicStep = 0;
        state.musicCycle = 0;
      }
    } catch (_) {}
  }

  function play(cue, options) {
    try {
      if (!state.soundEnabled || !state.unlocked || isHidden()) return;
      if (!state.ctx || !state.sfxBus) return;
      if (typeof cue !== 'string') return;
      var renderer = Object.prototype.hasOwnProperty.call(CUES, cue) ? CUES[cue] : null;
      if (!renderer) return;

      if (state.ctx.state === 'suspended' && typeof state.ctx.resume === 'function') {
        try {
          var p = state.ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (_) {}
      }

      var now = safeNow(state.ctx);
      var cooldown = CUE_COOLDOWN[cue] || 0.025;
      var last = state.lastCueTimes[cue] || -1;
      if (last >= 0 && now - last < cooldown) return;
      state.lastCueTimes[cue] = now;

      var pan = options && typeof options === 'object' ? clamp(options.pan, -1, 1, 0) : 0;
      var voice = createVoice(state.sfxVoices, state.sfxBus, pan);
      if (!voice) return;

      renderer(voice, now + 0.004);
      voice.finalize();
    } catch (_) {}
  }

  function stop() {
    try {
      stopSfx();
      stopMusic(true);
      if (state.ctx && state.reverbReturn) {
        state.reverbDucked = true;
        rampGain(state.reverbReturn.gain, 0, safeNow(state.ctx), 0.015);
      }
    } catch (_) {}
  }

  if (root) {
    root.BannerAudio = {
      unlock: unlock,
      setSound: setSound,
      setMusic: setMusic,
      setScene: setScene,
      play: play,
      stop: stop
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
