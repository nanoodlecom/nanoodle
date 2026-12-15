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
  const [mix, ...order] = plan;
  assert.deepEqual(mixers.map(l => l.to.node), [mix]);
  const prompt = id => {
    const source = graph.links.find(l => l.to.node === id && l.to.port === 'prompt')?.from.node;
    if (!source) return node(id).fields.prompt;
    const p = node(source);
    if (p.type === 'text') return inputs[p.name] ?? p.fields.text;
  };
  const uploads = {}, jobs = [];
  const pictures = order.map((id, i) => {
    const n = node(id);
    if (n.type === 'upload' && n.fields.image) return new URL(n.fields.image, 'https://nanoodle.com/').href;
    const data = readFileSync(resolve(root, '../guide/lighthouse-' + i + '.jpg')).toString('base64');
    const uri = 'data:image/jpeg;base64,' + data;
    if (n.type === 'upload') uploads[id] = uri;
    else jobs.push({ model: n.fields.model, prompt: prompt(id), data });
    return uri;
  });
  assert.equal(new Set(pictures).size, order.length);
  return {
    uploads,
    image(body) {
      if (body.model === node(mix).fields.model) {
        if (prompt(mix)) assert.equal(body.prompt, prompt(mix), 'lost mixing instructions');
        assert.equal(body.imageDataUrl?.length, pictures.length, 'wrong reference count');
        pictures.forEach((image, i) => assert(body.imageDataUrl[i] === image,
          'missing or misplaced reference ' + (i + 1) + ' (' + order[i] + ')'));
        return;
      }
      const matching = jobs.filter(j => j.model === body.model);
      if (!matching.length) return;
      const job = matching.find(j => !j.prompt || j.prompt === body.prompt);
      assert(job, 'unexpected reference prompt');
      return job.data;
    },
  };
}
