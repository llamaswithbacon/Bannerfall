// Run "node tests/balance.cjs 50" to exercise each opening on every field.
'use strict';
const assert = require('node:assert/strict');
const R = require('../src/engine.js');
const AI = require('../src/ai.js');
const { maps } = require('../src/data.js');
const runs = Math.min(1000,Math.max(1,Number(process.argv[2]) || 12));
const report = {};
for (const difficulty of ['easy','normal','hard']) {
  const totals = report[difficulty] = {};
  for (const map of Object.keys(maps)) {
    for (const first of [0,1]) {
      const row = totals[map + '-' + first] = { dawn:0, dusk:0, draw:0, rounds:0 };
      for (let seed = 1; seed <= runs; seed++) {
        const s = R.create({difficulty,map,first,seed});
        while (R.active(s)) {
          const cmd = AI.choose(s);
          const events = R.act(s,cmd);
          assert.ok(events, `Illegal AI command ${JSON.stringify(cmd)}`);
          assert.ok(s.actions < 1200, 'Unbounded battle');
          assert.equal(new Set(R.live(s).map(u => u.pos)).size,R.live(s).length);
          assert.ok(R.live(s).every(u => !R.rocks[map].has(u.pos) && u.hp <= u.max));
        }
        row[['dawn','dusk','draw'][s.winner]]++;
        row.rounds += s.round;
      }
      row.rounds = +(row.rounds / runs).toFixed(1);
    }
  }
  console.log(difficulty);
  console.table(totals);
}
