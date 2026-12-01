// Bundles test/render.jsx for Node and runs it (server-side render with sample data).
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
const out = '/tmp/rpc-render.cjs';
await esbuild.build({
    entryPoints: ['test/render.jsx'],
    outfile: out,
    bundle: true,
    platform: 'node',
    jsx: 'automatic',
    loader: { '.js': 'jsx' },
    define: { 'window.$C': 'undefined' },
    logLevel: 'error',
});
execFileSync('node', [out], { stdio: 'inherit' });
