import * as esbuild from 'esbuild';
import { readdirSync } from 'node:fs';

const pages = readdirSync('src/pages');
await esbuild.build({
    entryPoints: Object.fromEntries(pages.map((p) => [p, `src/pages/${p}/index.jsx`])),
    outdir: '../rp_companion/appserver/static/pages',
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2019'],
    jsx: 'automatic',
    loader: { '.js': 'jsx' },
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'none',
    logLevel: 'info',
});
