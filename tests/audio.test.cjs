'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const AUDIO_SRC_PATH = path.resolve(__dirname, '..', 'src', 'audio.js');
const AUDIO_SRC = fs.readFileSync(AUDIO_SRC_PATH, 'utf8');

const ALL_CUES = [
  'click', 'open', 'turn', 'round', 'move', 'hoof', 'fly', 'melee',
  'arrow', 'magic', 'hit', 'death', 'wait', 'defend', 'bolt', 'mend',
  'fury', 'ward', 'victory', 'defeat', 'build', 'recruit',
  'treasure', 'mine', 'visit', 'dawn', 'encounter', 'trail', 'level'
];

function makeAudioParam(initial) {
  const param = {
    value: initial,
    events: [],
    setValueAtTime(v, t) {
      assert(Number.isFinite(v) && Number.isFinite(t), 'setValueAtTime requires finite args');
      param.value = v;
      param.events.push(['set', v, t]);
    },
    linearRampToValueAtTime(v, t) {
      assert(Number.isFinite(v) && Number.isFinite(t), 'linearRamp requires finite args');
      param.value = v;
      param.events.push(['linear', v, t]);
    },
    exponentialRampToValueAtTime(v, t) {
      assert(Number.isFinite(v) && v > 0 && Number.isFinite(t), 'exponentialRamp requires positive finite value');
      param.value = v;
      param.events.push(['exp', v, t]);
    },
    cancelScheduledValues(t) {
      assert(Number.isFinite(t), 'cancelScheduledValues requires finite time');
      param.events.push(['cancel', t]);
    }
  };
  return param;
}

function createMockWebAudioEnv(options) {
  const opts = options || {};
  const instances = [];
  const intervals = new Map();
  const timeouts = new Map();
  let nextTimerId = 1;
  const listeners = Object.create(null);

  const mockDocument = {
    hidden: Boolean(opts.initialHidden),
    addEventListener(evt, fn) {
      if (!listeners[evt]) listeners[evt] = [];
      listeners[evt].push(fn);
    },
    dispatch(evt) {
      const list = listeners[evt] || [];
      for (const fn of list) fn();
    }
  };

  class MockAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 0;
      this.state = opts.initialState || 'suspended';
      this.destination = { kind: 'destination' };
      this.resumeCalls = 0;
      this.oscillators = [];
      this.bufferSources = [];
      this.panners = [];
      this.gains = [];
      instances.push(this);
      if (opts.noStereoPanner) this.createStereoPanner = undefined;
      if (opts.noConvolver) this.createConvolver = undefined;
      if (opts.noCompressor) this.createDynamicsCompressor = undefined;
    }

    resume() {
      this.resumeCalls += 1;
      if (opts.rejectResume) {
        return Promise.reject(new Error('blocked'));
      }
      this.state = 'running';
      return Promise.resolve();
    }

    createGain() {
      const node = {
        kind: 'gain',
        gain: makeAudioParam(1),
        connectedTo: [],
        disconnected: false,
        connect(dest) { this.connectedTo.push(dest); return dest; },
        disconnect() { this.disconnected = true; }
      };
      this.gains.push(node);
      return node;
    }

    createOscillator() {
      const node = {
        kind: 'osc',
        type: 'sine',
        frequency: makeAudioParam(440),
        detune: makeAudioParam(0),
        startedAt: null,
        stoppedAt: null,
        disconnected: false,
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
        start(t) {
          assert(Number.isFinite(t), 'osc.start requires finite time');
          this.startedAt = t;
        },
        stop(t) {
          assert(Number.isFinite(t), 'osc.stop requires finite time');
          this.stoppedAt = t;
        }
      };
      this.oscillators.push(node);
      return node;
    }

    createBuffer(channels, length, sampleRate) {
      const channelData = [];
      for (let i = 0; i < channels; i++) {
        channelData.push(new Float32Array(length));
      }
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData(ch) { return channelData[ch]; }
      };
    }

    createBufferSource() {
      const node = {
        kind: 'bufferSource',
        buffer: null,
        loop: false,
        startedAt: null,
        stoppedAt: null,
        disconnected: false,
        connect(dest) { return dest; },
        disconnect() { this.disconnected = true; },
        start(t) {
          assert(Number.isFinite(t), 'bufferSource.start requires finite time');
          this.startedAt = t;
        },
        stop(t) {
          assert(Number.isFinite(t), 'bufferSource.stop requires finite time');
          this.stoppedAt = t;
        }
      };
      this.bufferSources.push(node);
      return node;
    }

    createBiquadFilter() {
      return {
        kind: 'filter',
        type: 'lowpass',
        frequency: makeAudioParam(1000),
        Q: makeAudioParam(1),
        connect(dest) { return dest; },
        disconnect() {}
      };
    }

    createStereoPanner() {
      const node = {
        kind: 'panner',
        pan: makeAudioParam(0),
        connect(dest) { return dest; },
        disconnect() {}
      };
      this.panners.push(node);
      return node;
    }

    createConvolver() {
      return {
        kind: 'convolver',
        buffer: null,
        connect(dest) { return dest; },
        disconnect() {}
      };
    }

    createDynamicsCompressor() {
      return {
        kind: 'compressor',
        threshold: makeAudioParam(-24),
        knee: makeAudioParam(30),
        ratio: makeAudioParam(12),
        attack: makeAudioParam(0.003),
        release: makeAudioParam(0.25),
        connect(dest) { return dest; },
        disconnect() {}
      };
    }

    createWaveShaper() {
      return {
        kind: 'shaper',
        curve: null,
        connect(dest) { return dest; },
        disconnect() {}
      };
    }
  }

  const sandbox = {
    Math,
    Number,
    Array,
    Object,
    Set,
    Float32Array,
    Promise,
    Error,
    document: opts.noDocument ? undefined : mockDocument,
    AudioContext: opts.noAudio ? undefined : MockAudioContext,
    setInterval(fn, ms) {
      const id = nextTimerId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(fn, ms) {
      const id = nextTimerId++;
      timeouts.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  vm.runInNewContext(AUDIO_SRC, sandbox, { filename: 'audio.js' });

  return {
    api: sandbox.BannerAudio,
    instances,
    intervals,
    timeouts,
    document: mockDocument,
    flushTimeouts() {
      for (const [id, entry] of Array.from(timeouts.entries())) {
        timeouts.delete(id);
        entry.fn();
      }
    }
  };
}

async function runTests() {
  // 1. Unsupported audio / headless environment fails silently
  {
    const env = createMockWebAudioEnv({ noAudio: true, noDocument: true });
    assert.deepStrictEqual(
      Object.keys(env.api).sort(),
      ['play', 'setMusic', 'setScene', 'setSound', 'stop', 'unlock']
    );
    env.api.setScene('world');
    env.api.setScene('town');
    env.api.setScene('battle');
    env.api.setScene('unknown');
    env.api.setSound(false);
    env.api.setMusic(true);
    env.api.unlock();
    env.api.setSound(true);
    for (const cue of ALL_CUES) {
      env.api.play(cue, { pan: 0.5 });
    }
    env.api.play('nonexistent_cue');
    env.api.play(null);
    env.api.play(123, { pan: NaN });
    env.api.stop();
    assert.strictEqual(env.instances.length, 0);
  }

  // 2. Autoplay restriction: no AudioContext before unlock(), setters work before unlock()
  {
    const env = createMockWebAudioEnv({ initialState: 'suspended' });
    env.api.setMusic(true);
    env.api.setSound(false);
    env.api.setSound(true);
    env.api.play('click');
    env.api.stop();
    assert.strictEqual(env.instances.length, 0, 'AudioContext must not be created before unlock()');

    env.api.unlock();
    assert.strictEqual(env.instances.length, 1, 'unlock() creates AudioContext');
    const ctx = env.instances[0];
    assert.strictEqual(ctx.resumeCalls, 1, 'unlock() resumes suspended AudioContext');
    await Promise.resolve();
    assert(env.intervals.size === 1, 'music starts after unlock() when setMusic(true) was called prior');
    env.api.stop();
  }

  // 3. Default states: sound enabled, music disabled
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    assert.strictEqual(env.intervals.size, 0, 'music must start disabled by default');
    env.api.play('click');
    const ctx = env.instances[0];
    assert(ctx.oscillators.length > 0 || ctx.bufferSources.length > 0, 'sound starts enabled by default');
    env.api.stop();
  }

  // 4. All 29 cues + pan clamping + bounded durations
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    const ctx = env.instances[0];
    const pans = [-1, 0, 1, -5, 5, NaN, undefined];
    ALL_CUES.forEach((cue, i) => {
      ctx.currentTime += 1.0;
      const oscBefore = ctx.oscillators.length;
      const bufBefore = ctx.bufferSources.length;
      const panVal = pans[i % pans.length];
      env.api.play(cue, panVal === undefined ? undefined : { pan: panVal });
      const created =
        (ctx.oscillators.length - oscBefore) +
        (ctx.bufferSources.length - bufBefore);
      assert(created > 0, `cue '${cue}' should schedule audio nodes`);
    });

    for (const osc of ctx.oscillators) {
      assert(osc.startedAt !== null && osc.stoppedAt !== null, 'all oscillators must have start and stop');
      assert(osc.stoppedAt > osc.startedAt, 'oscillator stop must be after start');
    }
    for (const src of ctx.bufferSources) {
      assert(src.startedAt !== null && src.stoppedAt !== null, 'all bufferSources must have start and stop');
      assert(src.stoppedAt > src.startedAt, 'bufferSource stop must be after start');
    }
    for (const p of ctx.panners) {
      assert(p.pan.value >= -1 && p.pan.value <= 1, `panner value ${p.pan.value} out of [-1, 1]`);
    }
    env.api.stop();
  }

  // 5. Independent mute toggles & prompt silencing on mute / stop
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    const ctx = env.instances[0];

    env.api.setMusic(true);
    assert.strictEqual(env.intervals.size, 1, 'music scheduler active');

    env.api.play('victory');
    const sfxOscCount = ctx.oscillators.length;
    assert(sfxOscCount > 0);
    const victoryOsc = ctx.oscillators[ctx.oscillators.length - 1];
    const originalVictoryStop = victoryOsc.stoppedAt;

    // Muting sound silences SFX immediately without stopping music
    env.api.setSound(false);
    assert(victoryOsc.stoppedAt < originalVictoryStop, 'muting sound must promptly stop active SFX voices');
    assert.strictEqual(env.intervals.size, 1, 'music must continue when sound is muted');
    const countAfterMute = ctx.oscillators.length;
    env.api.play('melee');
    assert.strictEqual(ctx.oscillators.length, countAfterMute, 'play() is silent when sound is muted');

    // Unmuting sound while muting music keeps sound working
    env.api.setSound(true);
    env.api.setMusic(false);
    assert.strictEqual(env.intervals.size, 0, 'music scheduler stopped when music muted');
    ctx.currentTime += 1.0;
    env.api.play('arrow');
    assert(ctx.oscillators.length > countAfterMute, 'SFX still plays when music is muted');

    // stop() silences both SFX and music promptly, and leaves future play() working
    env.api.setMusic(true);
    assert.strictEqual(env.intervals.size, 1);
    env.api.stop();
    assert.strictEqual(env.intervals.size, 0, 'stop() stops music scheduler');
    const beforePostStop = ctx.oscillators.length;
    ctx.currentTime += 1.0;
    env.api.play('hit');
    assert(ctx.oscillators.length > beforePostStop, 'play() works after stop() when sound enabled');
    env.api.stop();
  }

  // 6. Tab visibility pauses/resumes music and ignores hidden play()
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    env.api.setMusic(true);
    assert.strictEqual(env.intervals.size, 1);

    const ctx = env.instances[0];
    env.document.hidden = true;
    env.document.dispatch('visibilitychange');
    assert.strictEqual(env.intervals.size, 0, 'music scheduler must pause when tab hidden');

    const oscWhileHidden = ctx.oscillators.length;
    ctx.currentTime += 1.0;
    env.api.play('magic');
    assert.strictEqual(ctx.oscillators.length, oscWhileHidden, 'play() ignored while tab hidden');

    env.document.hidden = false;
    env.document.dispatch('visibilitychange');
    assert.strictEqual(env.intervals.size, 1, 'music scheduler resumes when tab becomes visible');
    env.api.stop();
  }

  // 7. Polyphony cap & cleanup do not leak or throw
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    const ctx = env.instances[0];
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.1;
      env.api.play('melee', { pan: (i % 3) - 1 });
    }
    env.flushTimeouts();
    const disconnectedGains = ctx.gains.filter((g) => g.disconnected).length;
    assert(disconnectedGains > 0, 'finished/stolen voices should disconnect gain nodes');
    env.api.stop();
  }

  // 8. Degraded WebAudio (missing optional nodes + rejected resume) fails silently
  {
    const env = createMockWebAudioEnv({
      initialState: 'suspended',
      rejectResume: true,
      noStereoPanner: true,
      noConvolver: true,
      noCompressor: true
    });
    env.api.unlock();
    env.api.setMusic(true);
    await Promise.resolve();
    assert.strictEqual(env.intervals.size, 0, 'music scheduler does not run if resume() rejects');
    env.api.play('mend', { pan: -0.8 });
    env.api.stop();
  }

  // 9. Full 3-cycle score progression (384 steps) schedules cleanly without errors
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    env.api.setMusic(true);
    const ctx = env.instances[0];
    const timer = Array.from(env.intervals.values())[0];
    assert(timer, 'music timer must exist');
    for (let tick = 0; tick < 600; tick++) {
      ctx.currentTime += 0.3;
      timer.fn();
      env.flushTimeouts();
    }
    assert(ctx.oscillators.length > 50, 'score must schedule melodic and harmonic notes across cycles');
    for (const osc of ctx.oscillators) {
      assert(osc.stoppedAt > osc.startedAt, 'every score oscillator must have finite stop > start');
    }
    env.api.stop();
  }

  // 10. setScene does not create AudioContext pre-unlock or auto-enable music
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.setScene('world');
    assert.strictEqual(env.instances.length, 0, 'setScene before unlock must not create AudioContext');

    env.api.unlock();
    const ctx = env.instances[0];
    assert.strictEqual(env.intervals.size, 0, 'music must stay disabled after setScene when music is off');
    env.api.setScene('town');
    env.api.setScene('battle');
    env.api.setScene('invalid_scene');
    assert.strictEqual(env.intervals.size, 0, 'setScene must never auto-enable music');
    assert.strictEqual(ctx.oscillators.length, 0, 'no music oscillators scheduled when music is off');

    // Tab hidden: setScene does not start music even if musicEnabled is true
    env.api.setMusic(true);
    env.document.hidden = true;
    env.document.dispatch('visibilitychange');
    assert.strictEqual(env.intervals.size, 0);
    env.api.setScene('world');
    assert.strictEqual(env.intervals.size, 0, 'setScene while tab hidden must not start scheduler');
    env.api.stop();
  }

  // 11. World & Town scores run full 3-cycle progressions and are distinct from Battle
  {
    function captureSceneProfile(sceneName) {
      const env = createMockWebAudioEnv({ initialState: 'running' });
      env.api.unlock();
      if (sceneName !== undefined) env.api.setScene(sceneName);
      env.api.setMusic(true);
      const ctx = env.instances[0];
      const timer = Array.from(env.intervals.values())[0];
      assert(timer, `music timer must exist for scene '${sceneName || 'default'}'`);
      for (let tick = 0; tick < 600; tick++) {
        ctx.currentTime += 0.3;
        timer.fn();
        env.flushTimeouts();
      }
      assert(ctx.oscillators.length > 50, `scene '${sceneName || 'default'}' must schedule notes`);
      for (const osc of ctx.oscillators) {
        assert(osc.stoppedAt > osc.startedAt, 'all oscillators must have stoppedAt > startedAt');
      }
      for (const src of ctx.bufferSources) {
        assert(src.stoppedAt > src.startedAt, 'all bufferSources must have stoppedAt > startedAt');
      }
      const freqs = new Set(
        ctx.oscillators
          .filter((o) => o.type !== 'sine' || o.frequency.events.length > 0)
          .map((o) => Math.round(o.frequency.events[0][1]))
      );
      const oscCount = ctx.oscillators.length;
      const bufCount = ctx.bufferSources.length;
      env.api.stop();
      return { freqs, oscCount, bufCount };
    }

    const battle = captureSceneProfile(undefined); // default is 'battle'
    const battleExplicit = captureSceneProfile('battle');
    const world = captureSceneProfile('world');
    const town = captureSceneProfile('town');

    assert.strictEqual(battle.oscCount, battleExplicit.oscCount, 'default scene matches explicit battle');
    assert(
      world.oscCount !== battle.oscCount || world.bufCount !== battle.bufCount,
      'world score should be distinct from battle score'
    );
    assert(
      town.oscCount !== battle.oscCount || town.freqs.size !== battle.freqs.size,
      'town score should be distinct from battle score'
    );
    assert(
      town.oscCount !== world.oscCount || town.bufCount !== world.bufCount,
      'town score should be distinct from world score'
    );
  }

  // 12. Soft scene transitions: no abrupt cut to silence, no scheduling/polyphony leaks
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    env.api.setMusic(true);
    const ctx = env.instances[0];
    const timer = Array.from(env.intervals.values())[0];
    assert.strictEqual(env.intervals.size, 1);

    // Advance slightly so battle voices are active
    for (let i = 0; i < 4; i++) {
      ctx.currentTime += 0.3;
      timer.fn();
    }
    const battleOscCount = ctx.oscillators.length;
    assert(battleOscCount > 0);
    const origStops = ctx.oscillators.map((o) => o.stoppedAt);
    const musicGain = ctx.gains[3]; // master, sfxGain, sfxBus, musicGain

    // Switch scene softly: musicGain must stay non-zero, interval stays singular
    env.api.setScene('world');
    assert.strictEqual(env.intervals.size, 1, 'scene change must not leak music intervals');
    assert(musicGain.gain.value > 0, 'musicGain must not cut to 0 during scene change');
    // Outgoing long battle oscillators should fade gently (>= 0.2s past switch time, never cut to 15ms)
    for (let i = 0; i < battleOscCount; i++) {
      const osc = ctx.oscillators[i];
      assert(osc.stoppedAt > osc.startedAt, 'outgoing oscillator stop remains after start');
      if (origStops[i] >= ctx.currentTime + 0.45) {
        assert(
          osc.stoppedAt >= ctx.currentTime + 0.2,
          'outgoing note must fade gently rather than cutting immediately to silence'
        );
      }
    }

    // Repeated rapid scene transitions must not leak timers or unbounded voices
    const scenes = ['town', 'battle', 'world', 'town', 'world', 'battle'];
    for (const s of scenes) {
      ctx.currentTime += 0.08;
      env.api.setScene(s);
      timer.fn();
      assert.strictEqual(env.intervals.size, 1, 'exactly one scheduler interval after rapid setScene');
    }

    // Same-scene call is a no-op
    const oscBeforeNoop = ctx.oscillators.length;
    env.api.setScene('battle');
    assert.strictEqual(ctx.oscillators.length, oscBeforeNoop, 'same-scene setScene is a no-op');

    // Flush cleanup timeouts and verify disconnected gains
    ctx.currentTime += 2.0;
    env.flushTimeouts();
    const disconnectedCount = ctx.gains.filter((g) => g.disconnected).length;
    assert(disconnectedCount > 0, 'faded scene buses and voices must disconnect cleanly');

    for (const osc of ctx.oscillators) {
      assert(osc.stoppedAt > osc.startedAt, 'all oscillators across scene switches have stop > start');
    }

    // stop() immediately clears scheduler and silences active + fading voices
    env.api.setScene('town');
    env.api.stop();
    assert.strictEqual(env.intervals.size, 0, 'stop() stops music scheduler after scene switch');
  }

  // 13. 'trail' cue respects cooldown throttling and schedules after cooldown
  {
    const env = createMockWebAudioEnv({ initialState: 'running' });
    env.api.unlock();
    const ctx = env.instances[0];
    ctx.currentTime = 1.0;
    env.api.play('trail');
    const afterFirst = ctx.oscillators.length;
    assert(afterFirst > 0, 'trail cue schedules audio');
    ctx.currentTime += 0.02;
    env.api.play('trail');
    assert.strictEqual(ctx.oscillators.length, afterFirst, 'trail cue throttled inside cooldown');
    ctx.currentTime += 0.08;
    env.api.play('trail');
    assert(ctx.oscillators.length > afterFirst, 'trail cue plays again after cooldown');
    env.api.stop();
  }

  console.log('BannerAudio smoke tests passed (' + ALL_CUES.length + ' cues verified).');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
