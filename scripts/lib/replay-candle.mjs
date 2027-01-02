// Play the published candle graph with the reviewed hardware replies. Only
// the checked conformance stand-in runs. It reads the designs as text.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { basicCases, stageCases } from '../executors/protocols.mjs';
import { asks } from '../fixtures/circuit/candle-answers.mjs';
import { json } from './workflow-catalog.mjs';

export async function replayCandle(js, graph, replay) {
  assert.deepEqual(graph.nodes.map(n => n.type).sort(), ['case', 'circuit', 'comment', 'program', 'text', 'upload']);
  using temp = mkdtempDisposableSync(join(tmpdir(), 'nanoodle-candle-'));
  const root = join(js, 'conformance'), path = join(root, 'cases/media/hardware.json');
  const rows = JSON.parse(readFileSync(path, 'utf8'));
  const cases = ['circuit-repair', 'case', 'program-repair'].map(name =>
    ({ id: 'media/hardware#' + name, path, case: rows.find(c => c.name === name) }));
  const { selected, pending } = stageCases(basicCases(cases), join(root, 'run.mjs'), temp.path,
    json('../scripts/executors/baseline.json').fixtures);
  assert.deepEqual(pending, [], 'Review changed hardware fixtures before replaying the candle');
  const [circuit, box, program] = selected.map(c => c.case);
  const [list, compare, code, repair] = circuit.routes;
  const replies = {
    circuit: { list, compare, code, repair },
    case: { list: box.routes[1], compare: box.routes[2], code: box.routes[4] },
    program: { code: program.routes[0], repair: program.routes[1] },
  };
  const turns = { circuit: [], case: [], program: [] };
  const fields = id => graph.nodes.find(n => n.id === id).fields;
  let inside;
  return await replay({
    answer(messages, model) {
      const { step, kind, text } = asks({ messages });
      assert.equal(model, fields(step).model);
      if (kind === 'code') {
        assert(text.includes('REQUEST\n' + fields('request').text), step + ' lost the candle request');
        assert(messages.flatMap(m => m.content).some(p => p.image_url?.url === fields('sketch').image),
          step + ' lost the candle sketch');
      }
      turns[step].push(kind);
      return replies[step][kind].json.choices[0].message.content;
    },
    kit(job) {
      const reply = JSON.parse(execFileSync(process.execPath, [circuit.assets.kit.fixture], {
        env: {}, input: JSON.stringify(job) + '\n', timeout: 10000,
      }));
      if (job.do === 'circuit') {
        // The stand-in's lamp has no controller. Supply the parts and pin
        // connections that the Program fixture exercises on its lamp.
        const { parts, nets } = JSON.parse(program.graph.nodes[0].fields.text);
        reply.outputs.circuit = JSON.stringify({ ...JSON.parse(reply.outputs.circuit), parts, nets });
      }
      if (job.do === 'case') inside = job;
      return reply;
    },
    check({ nodes }) {
      assert.deepEqual(turns, {
        circuit: ['list', 'code', 'repair', 'compare'], case: ['list', 'code', 'compare'], program: ['code', 'repair'],
      });
      assert.equal(inside.circuit, nodes.circuit.out.circuit);
      assert.equal(inside.mesh, nodes.circuit.out.model);
      for (const id of ['circuit', 'case']) {
        assert.match(nodes[id].out.report, /^finished:/);
        assert.match(nodes[id].out.files, /^data:application\/zip;base64,UEs/);
      }
      assert.equal(nodes.program.out.program, program.expect.outputs.Program);
      assert.match(nodes.program.out.report, /^finished, but nobody has run it:/);
    },
  });
}
