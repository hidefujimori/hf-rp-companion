import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
const out = '/tmp/rpc-lint-render.cjs';
await esbuild.build({ entryPoints: ['test/lint-render.jsx'], outfile: out, bundle: true, platform: 'node', jsx: 'automatic', loader: { '.js': 'jsx' }, define: { 'window.$C': 'undefined' }, logLevel: 'error' });
execFileSync('node', [out, ...process.argv.slice(2)], { stdio: 'inherit' });
