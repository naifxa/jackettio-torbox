import {createHash} from 'node:crypto';
export function isLegalBlock(error){return error?.rdCode===35||error?.httpStatus===451||error?.rdReason==='rd_blocked'}
export function createBlockedCache({clock=Date.now,ttl=6*60*60*1000,max=5000}={}){
  const entries=new Map();
  const key=(token,hash)=>typeof token==='string'&&token.trim()&&/^[a-f0-9]{40}$/i.test(hash||'')?createHash('sha256').update(token.trim()).digest('hex')+':'+hash.toLowerCase():null;
  return {
    has(token,hash){const k=key(token,hash);if(!k)return false;const expiry=entries.get(k);if(!expiry)return false;if(expiry<=clock()){entries.delete(k);return false}return true},
    remember(token,hash,error){
      // Only confirmed rejection while adding this torrent; don't cache auth,
      // network errors, or individual file/link restrictions as a whole-torrent block.
      if(!isLegalBlock(error)||error?.rdStage!=='add')return false;
      const k=key(token,hash);if(!k)return false;
      entries.delete(k);entries.set(k,clock()+ttl);
      while(entries.size>max)entries.delete(entries.keys().next().value);
      return true;
    }
  };
}
export const blockedTorrents=createBlockedCache();
