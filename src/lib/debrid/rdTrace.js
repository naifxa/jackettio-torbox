import {randomUUID,createHmac} from 'node:crypto';
import {classifyPlaybackError} from './rdDiagnostics.js';
// Explicit allowlists: never serialize an arbitrary upstream response, URL or error.
const events=new Set(['start','account_lookup','api_start','api_response','api_failure','torrent_status','file_selected','link_ready','redirect','failure','cached_block','invalid_config']);
const stages=new Set(['list','add','info','select','unrestrict','poll','cached_block','unknown']);
const statuses=new Set(['magnet_conversion','waiting_files_selection','queued','downloading','compressing','uploading','downloaded','magnet_error','error','virus','dead','ready','pending','failed','unknown']);
const extensions=new Set(['mp4','m4v','mkv','webm','mov','avi','ogv','ts','mpg','mpeg','unknown']);
const methods=new Set(['GET','POST','PUT']);
const integers=['durationMs','httpStatus','rdCode','progress','fileCount','videoCount','fileBytes','attempt'];
export function videoExtension(path){const ext=typeof path==='string'?path.split('.').pop().toLowerCase():'';return extensions.has(ext)?ext:'unknown'}
export function createPlaybackTrace({token,hash,clock=Date.now,sink=row=>console.log(JSON.stringify(row))}={}){
  const traceId=randomUUID(),started=clock();
  // Stable only within the same account and hash; never log token or raw hash.
  const torrentRef=typeof token==='string'&&token.trim()&&/^[a-f0-9]{40}$/i.test(hash||'')?createHmac('sha256',token.trim()).update('rd-trace:'+hash.toLowerCase()).digest('hex').slice(0,20):undefined;
  const log=(step,fields={})=>{
    if(!events.has(step))return;
    const row={event:'rd_playback_trace',traceId,torrentRef,step,elapsedMs:Math.max(0,clock()-started)};
    for(const key of integers)if(Number.isSafeInteger(fields[key]))row[key]=fields[key];
    if(stages.has(fields.stage))row.stage=fields.stage;
    if(statuses.has(fields.status))row.status=fields.status;
    if(extensions.has(fields.extension))row.extension=fields.extension;
    if(methods.has(fields.method))row.method=fields.method;
    if(typeof fields.existing==='boolean')row.existing=fields.existing;
    if(['video','error_clip'].includes(fields.target))row.target=fields.target;
    if(fields.error){const d=classifyPlaybackError(fields.error);row.reason=d.reason;row.stage=stages.has(d.stage)?d.stage:row.stage||'unknown';if(Number.isInteger(d.httpStatus))row.httpStatus=d.httpStatus;if(Number.isInteger(d.rdCode))row.rdCode=d.rdCode;if(statuses.has(d.torrentStatus))row.status=d.torrentStatus}
    try{sink(row)}catch{/* logging must not change playback */}
  };
  return {traceId,log};
}
