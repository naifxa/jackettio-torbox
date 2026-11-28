import {createHash} from 'crypto';
import {ERROR} from './const.js';
import {wait, isVideo} from '../util.js';
import {accountStates, resolveSelectedVideo} from './rdPlayback.js';

export default class RealDebrid {

  static id = 'realdebrid';
  static name = 'Real-Debrid';
  static shortName = 'RD';
  static cacheCheckAvailable = false;
  static configFields = [
    {
      type: 'text', 
      name: 'debridApiKey', 
      label: `Real-Debrid API Key`, 
      required: true, 
      href: {value: 'https://real-debrid.com/apitoken', label:'Get API Key Here'}
    }
  ];

  #apiKey;
  #ip;

  constructor(userConfig) {
    Object.assign(this, this.constructor);
    this.#apiKey = String(userConfig.debridApiKey||'').trim();
    this.#ip = userConfig.ip || '';
  }

  async getAccountTorrentStates(){
    const rows=await this.#request('GET','/torrents',{query:{limit:100},signal:AbortSignal.timeout(2500)});
    return accountStates(rows);
  }

  async resolveVideo({hash,buffer,budgetMs=7000,trace}){
    return resolveSelectedVideo({hash,buffer,budgetMs,trace,request:(method,path,fields,opts)=>{
      const options={query:opts.query||{},onResponse:opts.onResponse,signal:AbortSignal.timeout(Math.max(1,Math.floor(opts.timeoutMs)))};
      if(opts.raw)options.body=fields;
      else if(fields){options.body=new FormData();for(const [k,v] of Object.entries(fields))options.body.append(k,v)}
      return this.#request(method,path,options);
    }});
  }

  async getTorrentsCached(torrents, isValidCachedFiles){
    return [];
    // const hashList = torrents.map(torrent => torrent.infos.infoHash).filter(Boolean);
    // const res = await this.#request('GET', `/torrents/instantAvailability/${hashList.join('/')}`);
    // return torrents.filter(torrent => {
    //   const cachedFiles = [];
    //   const caches = (res[torrent.infos.infoHash]?.rd || []).filter(this.#isVideoCache);
    //   for(const cache of caches){
    //     for(const file of Object.values(cache)){
    //       const f = {name: file.filename, size: file.filesize};
    //       if(!cachedFiles.includes(f))cachedFiles.push(f);
    //     }
    //   }
    //   return cachedFiles.length > 0 && isValidCachedFiles(cachedFiles);
    // });
  }

  async getProgressTorrents(torrents){
    const res = await this.#request('GET', '/torrents');
    return res.reduce((progress, torrent) => {
      progress[torrent.hash] = {
        percent: torrent.progress || 0,
        speed: torrent.speed || 0
      }
      return progress;
    }, {});
  }

  async getFilesFromHash(infoHash){
    return this.getFilesFromMagnet(`magnet:?xt=urn:btih:${infoHash}`, infoHash);
  }

  async getFilesFromMagnet(magnet, infoHash){
    const torrentId = await this.#searchTorrentIdByHash(infoHash);
    if(torrentId)return this.#getFilesFromTorrent(torrentId);
    const body = new FormData();
    body.append('magnet', magnet);
    const res = await this.#request('POST', `/torrents/addMagnet`, {body});
    return this.#getFilesFromTorrent(res.id);
  }

  async getFilesFromBuffer(buffer, infoHash){
    const torrentId = await this.#searchTorrentIdByHash(infoHash);
    if(torrentId)return this.#getFilesFromTorrent(torrentId);
    const body = buffer;
    const res = await this.#request('PUT', `/torrents/addTorrent`, {body});
    return this.#getFilesFromTorrent(res.id);
  }

  async getDownload(file){

    const [torrentId, fileId] = file.id.split(':');

    let torrent = await this.#request('GET', `/torrents/info/${torrentId}`);
    let body;

    if(torrent.status == 'waiting_files_selection'){

      // const caches = await this.#request('GET', `/torrents/instantAvailability/${torrent.hash}`);
      // const bestCache = (caches[torrent.hash]?.rd || [])
      //   .filter(cache => cache[fileId] && this.#isVideoCache(cache))
      //   .sort((a, b) => Object.values(b).length - Object.values(a).length)
      //   .shift();

      // const fileIds = bestCache ? Object.keys(bestCache) : torrent.files.filter(file => isVideo(file.path)).map(file => file.id);
      const fileIds = torrent.files.filter(file => isVideo(file.path)).map(file => file.id);
      body = new FormData();
      body.append('files', fileIds.join(','));

      await this.#request('POST', `/torrents/selectFiles/${torrentId}`, {body});
      torrent = await this.#request('GET', `/torrents/info/${torrentId}`);

    }

    if(torrent.status != 'downloaded'){
      throw new Error(ERROR.NOT_READY);
    }

    const linkIndex = torrent.files.filter(file => file.selected).findIndex(file => file.id == fileId);
    const link = torrent.links[linkIndex] || false;

    if(!link){
      throw new Error(`LinkIndex or link not found`);
    }

    body = new FormData();
    body.append('link', link);
    const res = await this.#request('POST', '/unrestrict/link', {body});
    return res.download;

  }

  async getUserHash(){
    return createHash('md5').update(this.#apiKey).digest('hex');
  }

  // Return false when a non video file is available in the cache to avoid rar files
  #isVideoCache(cache){
    return !Object.values(cache).find(file => !isVideo(file.filename));
  }

  async #getFilesFromTorrent(id){

    let torrent = await this.#request('GET', `/torrents/info/${id}`);

    return torrent.files.map((file, index) => {
      return {
        name: file.path.split('/').pop(),
        size: file.bytes,
        id: `${torrent.id}:${file.id}`,
        url: '',
        ready: null
      };
    });

  }

  async #searchTorrentIdByHash(hash){

    const torrents = await this.#request('GET', `/torrents`);

    for(let torrent of torrents){
      if(torrent.hash == hash && ['magnet_conversion', 'waiting_files_selection', 'queued', 'downloading', 'downloaded'].includes(torrent.status)){
        return torrent.id;
      }
    }

  }

  async #request(method, path, opts){

    opts = opts || {};
    opts = Object.assign(opts, {
      method,
      headers: Object.assign(opts.headers || {}, {
        'accept': 'application/json',
        'authorization': `Bearer ${this.#apiKey}`
      }),
      query: opts.query || {}
    });

    if(method == 'POST' || method == 'PUT'){
      opts.body = opts.body || new FormData();
      if(this.#ip && opts.body instanceof FormData)opts.body.append('ip', this.#ip);
    }

    const url = `https://api.real-debrid.com/rest/1.0${path}?${new URLSearchParams(opts.query).toString()}`;
    const {onResponse,...fetchOptions}=opts;
    const res = await fetch(url, fetchOptions);
    let data;

    try {
      data = await res.json();
    }catch(err){
      data = res.status >= 400 ? {error_code: -2, error: `Empty response ${res.status}`} : {};
    }

    if(typeof onResponse==='function')onResponse({httpStatus:res.status,rdCode:Number(data?.error_code)||0});
    if(!res.ok || data?.error_code){
      const code=Number(data?.error_code)||0;
      const reason={8:'expired_api_key',9:'access_denied',10:'two_factor_auth',11:'two_factor_auth',20:'not_premium',34:'rate_limit',35:'rd_blocked'}[code]||(res.status===451?'rd_blocked':res.status===429?'rate_limit':res.status===401?'expired_api_key':'rd_api_error');
      const fail=message=>Object.assign(new Error(message),{rdReason:reason,httpStatus:res.status,rdCode:code});
      switch(code){
        case 8:
          throw fail(ERROR.EXPIRED_API_KEY);
        case 9:
          throw fail(ERROR.ACCESS_DENIED);
        case 10:
        case 11:
          throw fail(ERROR.TWO_FACTOR_AUTH);
        case 20:
          throw fail(ERROR.NOT_PREMIUM);
        default:
          throw fail('Real-Debrid API request failed');
      }
    }

    return data;

  }

}