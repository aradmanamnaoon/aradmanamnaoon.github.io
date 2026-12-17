'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('homepage is a minimal, accessible one-page personal profile', () => {
  const html = read('index.html');
  const body = html.match(/<body\b[\s\S]*?<\/body>/i)?.[0] || '';
  assert.equal((body.match(/<h1\b/gi) || []).length, 1);
  for (const id of ['about', 'interests', 'skills', 'contact']) assert.match(body, new RegExp('id="' + id + '"'));
  for (const route of ['/projects/', '/skills/', '/research/', '/search/', '/Profile.pdf']) assert.equal(body.includes(route), false, route);
  assert.match(body, /Neuroscience/);
  assert.match(body, /Psychology/);
  assert.match(body, /AI engineering/);
  assert.match(body, /Statistical analysis/);
  assert.match(body, /Experimental design/);
  assert.match(body, /class="hero-portrait"[^>]+alt="Portrait of Seyyed Arad Hosseini Moghaddam"/);
  assert.doesNotMatch(body, /project-card|selected work|CV assistant|cv-chat|interaction-hub\.js/i);
  const nav = body.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)?.[0] || '';
  for (const id of ['about', 'interests', 'skills', 'contact']) assert.ok(nav.includes('href="#' + id + '"'));
  assert.match(nav, /href="\/"/);
});

test('metadata and structured data describe the new profile', () => {
  const html = read('index.html');
  assert.match(html, /<title>Neuroscience &amp; Psychology/);
  const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(block, 'JSON-LD exists');
  const graph = JSON.parse(block)['@graph'];
  assert.ok(graph.some(item => item['@type'] === 'Person'));
  assert.ok(graph.some(item => Array.isArray(item['@type']) && item['@type'].includes('ProfilePage')));
  assert.doesNotMatch(block, /projects\//i);
});

test('sitemap and service worker expose only the one-page route', () => {
  const sitemap = read('sitemap.xml');
  assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), ['https://aradmanamnaoon.github.io/']);
  const worker = read('service-worker.js');
  assert.match(worker, /arad-profile-v22/);
  assert.doesNotMatch(worker, /['"]\/(?:projects|skills|research|search)\//);
});

test('secondary HTML routes are retired', () => {
  for (const route of ['projects/index.html', 'research/index.html', 'skills/index.html', 'search/index.html']) {
    assert.equal(fs.existsSync(path.join(ROOT, route)), false, route);
  }
  const projects = path.join(ROOT, 'projects');
  if (fs.existsSync(projects)) {
    const pending = [projects];
    while (pending.length) {
      const dir = pending.pop();
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) pending.push(file);
        else if (entry.name.toLowerCase() === 'index.html') assert.fail('Legacy project page remains: ' + path.relative(ROOT, file));
      }
    }
  }
});
