import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generatePosterSvg} from '../src/lib/poster.js';
test('multiline torrent card renders all details, with no legacy footer',()=>{const svg=generatePosterSvg('Open Movie','1080p\n12.50 GB\nSeeders: 250\nKnaben');for(const label of ['1080p','12.50 GB','Seeders: 250','Knaben'])assert.ok(svg.includes(label));assert.ok(!svg.includes('>TorBox<'));assert.ok(generatePosterSvg('Open Movie','2024').includes('>TorBox<'))});
