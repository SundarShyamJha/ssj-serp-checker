// Builds both downloads into dist/:
//   dist/ssj-serp-checker.mcpb            the Claude Desktop connector
//   dist/ssj-serp-checker-extension.zip   the Chrome extension (unzip, then Load unpacked)
// Needs the mcpb CLI (npm i -g @anthropic-ai/mcpb) and the zip command.
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
const run = (cmd, cwd) => execSync(cmd, { cwd: cwd || root, stdio: 'inherit' });

run('node scripts/sync-shared.js');
fs.mkdirSync(dist, { recursive: true });
for (const f of ['ssj-serp-checker.mcpb', 'ssj-serp-checker-extension.zip']) fs.rmSync(path.join(dist, f), { force: true });
run('mcpb validate manifest.json', path.join(root, 'connector'));
run(`mcpb pack . ${path.join(dist, 'ssj-serp-checker.mcpb')}`, path.join(root, 'connector'));
// The zip holds one folder, ssj-serp-checker-extension/, ready for "Load unpacked".
const stage = path.join(dist, 'ssj-serp-checker-extension');
fs.rmSync(stage, { recursive: true, force: true });
fs.cpSync(path.join(root, 'extension'), stage, { recursive: true });
run('zip -qr ssj-serp-checker-extension.zip ssj-serp-checker-extension', dist);
fs.rmSync(stage, { recursive: true, force: true });
console.log('Built dist/ssj-serp-checker.mcpb and dist/ssj-serp-checker-extension.zip');
