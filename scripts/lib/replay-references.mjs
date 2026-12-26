// What the instructions mean by "image 1", "image 2", etc. Keep this
// independent of the graph wires so a swapped or missing wire fails here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { root } from './workflow-catalog.mjs';

const expected = {
  'mix-the-references': ['mix', 'r1', 'r2', 'r3', 'r4'],
  'edit-with-references': ['edit', 'main', 'refjacket', 'refshades', 'refdog'],
  'storyboard-relay': ['repair', 'frame-two', 'frame-one'],
  'creator-ad': ['mix', 'creator', 'product'],
  'adetailer-finisher': ['pass2', 'pass1', 'src'],
  'room-point': ['place', 'room', 'objects'],
  'try-it-on': ['vton', 'person', 'garment'],
  'shrink-and-regrow': ['fix', 'regrow', 'paint'],
  'red-pen-edit': ['execute', 'paint', 'annotate'],
  'depth-restyle': [['restyle', 'paint', 'depth1'], ['fix', 'restyle', 'depth1']],
  // Two steps combine pictures here, and the second one starts from the first one's card.
  'stitched-holiday-cards': [['xmas', 'cloth', 'sky'], ['newyear', 'xmas', 'cloth', 'sky']],
};
const sameOrder = {
  'robot-two-scenes': 'mix-the-references',
  'rocket-ride': 'mix-the-references',
  owl: 'mix-the-references',
  'robot-lantern': 'storyboard-relay',
};

export function changeScarf(graph) {
  const step = graph.nodes.find(n => n.id === 'p2');
  const prompt = step.fields.text.replace('blue and white stripes', 'orange and white stripes');
  assert.notEqual(step.fields.text, prompt, 'cannot find the scarf edit');
  return { inputs: { [step.name]: prompt } };
}

// Give each generated reference or empty upload a distinct local image.
// Preserve saved files in the article examples. Identify concurrent jobs by
// their prompts, since the order in which providers see them can vary.
export function referencePictures(slug, graph, inputs = {}) {
  const name = slug.split('/').at(-1).split('--')[0];
  const plan = expected[sameOrder[name] ?? name];
  const node = id => graph.nodes.find(n => n.id === id);
  const mixers = graph.links.filter(l => l.to.port === 'image2' && node(l.to.node).type === 'edit');
  if (!plan && !mixers.length) return;
  assert(plan, 'Set the expected reference order for ' + slug);
  const plans = Array.isArray(plan[0]) ? plan : [plan];
  assert.deepEqual(mixers.map(l => l.to.node), plans.map(([mix]) => mix));
  const prompt = id => {
    const source = graph.links.find(l => l.to.node === id && l.to.port === 'prompt')?.from.node;
    if (!source) return node(id).fields.prompt;
    const p = node(source);
    if (p.type === 'text') return inputs[p.name] ?? p.fields.text;
  };
  const uploads = {}, jobs = [], made = new Map();
  const picture = id => {
    const n = node(id);
    if (n.type === 'upload' && n.fields.image) return new URL(n.fields.image, 'https://nanoodle.com/').href;
    const data = readFileSync(resolve(root, '../guide/lighthouse-' + made.size + '.jpg')).toString('base64');
    const uri = 'data:image/jpeg;base64,' + data;
    if (n.type === 'upload') uploads[id] = uri;
    else jobs.push({ id, model: n.fields.model, prompt: prompt(id), data });
    return uri;
  };
  const steps = plans.map(([mix, ...order]) => {
    // Two depth maps can share a model and a prompt. Check the actual source
    // of each wire even if the mock server returns identical bytes.
    order.forEach((id, i) => {
      const port = i ? 'image' + (i + 1) : 'image';
      const wire = graph.links.find(l => l.to.node === mix && l.to.port === port);
      assert.equal(wire?.from.node, id, slug + ' source for ' + mix + '.' + port);
    });
    for (const id of order) if (!made.has(id)) made.set(id, picture(id));
    return { mix, order, pictures: order.map(id => made.get(id)) };
  });
  assert.equal(new Set(made.values()).size, made.size);
  return {
    uploads,
    image(body) {
      const mixing = steps.filter(s => body.model === node(s.mix).fields.model);
      if (mixing.length) {
        // The two depth edits both take two pictures but start from different ones.
        const step = mixing.length > 1 ? mixing.find(s => s.order.length === body.imageDataUrl?.length &&
          s.pictures[0] === body.imageDataUrl[0]) : mixing[0];
        assert.equal(body.imageDataUrl?.length, step?.order.length, 'wrong reference count');
        const { mix, order, pictures } = step;
        if (prompt(mix)) assert.equal(body.prompt, prompt(mix), 'lost mixing instructions');
        pictures.forEach((image, i) => assert(body.imageDataUrl[i] === image,
          'missing or misplaced reference ' + (i + 1) + ' (' + order[i] + ')'));
        return jobs.find(j => j.id === mix)?.data;
      }
      const matching = jobs.filter(j => j.model === body.model);
      if (!matching.length) return;
      const job = matching.find(j => !j.prompt || j.prompt === body.prompt);
      assert(job, 'unexpected reference prompt');
      return job.data;
    },
  };
}
