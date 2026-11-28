import {ERROR} from './const.js';
import {isLegalBlock} from './rdBlocked.js';
// Only fixed diagnostics and numeric upstream codes, never URLs or response bodies.
const safeCode=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v)?v:undefined;
const num=v=>Number.isInteger(v)?v:undefined;
export function classifyPlaybackError(err){
  let reason=safeCode(err?.rdReason)||'unexpected';
  if(isLegalBlock(err))reason='rd_blocked';
  else if(err?.message===ERROR.NOT_READY)reason='not_ready';
  else if(err?.message===ERROR.EXPIRED_API_KEY)reason='expired_api_key';
  else if(err?.message===ERROR.ACCESS_DENIED)reason='access_denied';
  else if(err?.message===ERROR.NOT_PREMIUM)reason='not_premium';
  else if(err?.message===ERROR.TWO_FACTOR_AUTH)reason='two_factor_auth';
  else if(err?.rdCode===34||err?.httpStatus===429)reason='rate_limit';
  else if(['TimeoutError','AbortError'].includes(err?.name))reason='timeout';
  else if(err?.httpStatus===401)reason='expired_api_key';
  const clips={rd_blocked:'rd_blocked',not_ready:'not_ready',expired_api_key:'expired_api_key',access_denied:'access_denied',not_premium:'not_premium',two_factor_auth:'two_factor_auth'};
  return {reason,stage:safeCode(err?.rdStage)||'unknown',httpStatus:num(err?.httpStatus),rdCode:num(err?.rdCode),torrentStatus:safeCode(err?.torrentStatus),clip:clips[reason]||'error'};
}
export function playbackFailure(res,err,route,traceId){
  const d=classifyPlaybackError(err);
  console.warn(JSON.stringify({event:'rd_playback_failure',route,traceId,...d}));
  res.set('X-Jackettio-Error',d.reason);
  return res.redirect(302,'/videos/'+d.clip+'.mp4');
}
