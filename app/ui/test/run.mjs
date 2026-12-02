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
    // RPC_LANG=en renders as if the page were under /en-US/.
    banner: process.env.RPC_LANG === 'en' ? { js: "globalThis.window = { location: { pathname: '/en-US/app/rp_companion/workspace' } };" } : undefined,
});
execFileSync('node', [out], { stdio: 'inherit', env: process.env });
