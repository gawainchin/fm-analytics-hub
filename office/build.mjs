import {build} from 'esbuild'
import {skinAssets, skinStyles} from './skin-build.mjs'
import {copyFile, mkdir, writeFile} from 'node:fs/promises'
await mkdir('dist',{recursive:true})
await copyFile('badge.svg','dist/badge.svg')
await skinAssets('../docs/skins')
await build({plugins:[skinStyles],external:['/assets/*'],entryPoints:['main.tsx'],outfile:'dist/app.js',bundle:true,minify:true,target:'es2022'})
await writeFile('dist/index.html',`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Northbridge FC · FM Analytics Hub demo</title><script src="/assets/skin.js"></script><link rel="stylesheet" href="/app.css">
<link rel="icon" href="/assets/favicon.svg"><script defer src="/app.js"></script></head>
<body><div id="root"></div></body></html>`)
