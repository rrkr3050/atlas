import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowRight, Check, ChevronRight, Clipboard, CodeXml, Command, FileCode2, Link2, Loader2, Map, MessageSquareText, Orbit, RefreshCw, Search, Send, Sparkles, Terminal, X} from 'lucide-react'
import '@xyflow/react/dist/style.css'
import './styles.css'
import Canvas,{levelNames,theme} from './Canvas'
import {focus,indexGraph,initial,type Entry,type Graph,type Index,type Item} from './graph'

async function api<T>(path:string, data?:unknown):Promise<T>{
  const r=await fetch('/api/'+path,data===undefined?{cache:'no-store'}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  })
  const result=await r.json().catch(()=>null)
  if(!r.ok || !result){
    const detail=result?.detail
    throw Error(typeof detail==='string'?detail:'API に接続できません ('+r.status+')')
  }
  return result as T
}
const problem=(err:unknown)=>err instanceof Error?err.message:'通信に失敗しました'
type Run={status:string;jobId?:string;output?:string;error?:string;detail?:string}
type Review={scope:string;prompt:string;nodeId:string;message:string;canRun:boolean}
const resultNames:Record<string,string>={running:'実行中',queued:'待機中',succeeded:'CLI 送信完了',failed:'失敗',timed_out:'タイムアウト',preview:'プレビュー'}
function Picker({ix,go}:{ix:Index;go:(next:Entry)=>void}){
  const [query,setQuery]=useState(''),[show,setShow]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const results=[...ix.items.values()].filter(n=>[n.label,n.id,...n.paths??[]].join(' ').toLowerCase().includes(query.toLowerCase())).slice(0,20)
  const choose=(n:Item)=>{go(focus(ix,n.id));setShow(false);setQuery('');input.current?.blur()}
  useEffect(()=>{
    function key(e:KeyboardEvent){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();input.current?.focus()}}
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
  },[])
  return <div className="finder" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setShow(false)}}>
    <Search/><input ref={input} aria-label="ノードを検索" value={query} placeholder="ノード・パスを検索" onFocus={()=>setShow(true)}
      onChange={e=>{setQuery(e.target.value);setShow(true)}} onKeyDown={e=>{
        if(e.key==='Escape'){setShow(false);input.current?.blur()}
        if(e.key==='Enter' && results[0])choose(results[0])
      }}/>
    <kbd>Ctrl K</kbd>
    {show&&<div className="matches">
      {results.map(n=><button key={n.id} onClick={()=>choose(n)}>{ix.path(n.id).map(x=>x.label).join('  ›  ')}</button>)}
      {!results.length&& <p>一致するノードはありません</p>}
    </div>}
  </div>
}
function Chips({ids,ix,go}:{ids:string[];ix:Index;go:(next:Entry)=>void}){
  return <div className="chips">{ids.length?ids.map(id=><button title={ix.path(id).map(n=>n.label).join(' › ')} key={id} onClick={()=>go(focus(ix,id))}>{ix.items.get(id)?.label??id}</button>):<span>なし</span>}</div>
}
function Inspector({ix,entry,go,configured,demo}:{ix:Index;entry:Entry;go:(next:Entry)=>void;configured:boolean;demo:boolean}){
  const {selected}=entry,n=ix.items.get(selected)!,path=ix.path(selected)
  const scope=path.map(n=>n.label).join(' › ')
  const kids=ix.children.get(selected)??[], {incoming,outgoing}=ix.neighbors(selected)
  const {Icon,tone}=theme(n)
  const [drafts,setDrafts]=useState<Record<string,string>>({})
  const text=drafts[selected]??''
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[copied,setCopied]=useState(false)
  const [review,setReview]=useState<Review|null>(null), [run,setRun]=useState<Run|null>(null)
  const [confirm,setConfirm]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null), area=useRef<HTMLTextAreaElement>(null)
  const info=useRef<HTMLDivElement>(null)
  const running=run?.status==='running'||run?.status==='queued'
  useEffect(()=>{setError('');info.current?.scrollTo(0,0)},[selected])
  useEffect(()=>{
    if(!running||!run?.jobId)return
    let done=false
    const id=run.jobId
    const timer=setTimeout(()=>{
      api<Run>('jobs/'+encodeURIComponent(id)).then(job=>{if(!done)setRun({...job,jobId:id})})
        .catch(e=>{if(!done)setRun({status:'unknown',jobId:id,error:'状態の取得に失敗。再実行の前に確認してください。 '+problem(e)})})
    },900)
    return()=>{done=true;clearTimeout(timer)}
  },[run,running])
  async function preview(){
    if(!text.trim() || busy || running)return
    setBusy(true);setError('');setRun(null);setConfirm(false);setCopied(false)
    try{
      const {prompt}=await api<{prompt:string}>('prompt',{nodeId:selected,message:text})
      setReview({scope,prompt,nodeId:selected,message:text,canRun:configured && !demo && path[0]?.kind==='app'})
      dialog.current?.showModal()
    } catch(e){setError(problem(e))}
    finally{setBusy(false)}
  }
  async function dispatch(execute:boolean) {
    if(!review||busy||running||(execute&&(!review.canRun||!confirm)))return
    setBusy(true);setConfirm(false)
    try {
      const response=await api<Run & {prompt:string}>('dispatch',{nodeId:review.nodeId,message:review.message,execute,...(execute?{expectedPrompt:review.prompt}:{})})
      setRun(response)
      if(response.prompt && !execute)setReview({...review,prompt:response.prompt})
    }catch(e){setRun({status:'failed',error:problem(e)})}
    finally{setBusy(false)}
  }
  async function copy(){
    if(!review)return
    let ok=false
    try{await navigator.clipboard.writeText(review.prompt);ok=true}
    catch{area.current?.focus();area.current?.select();try{ok=document.execCommand('copy')}catch{/* manual copy */}}
    setCopied(ok)
    if(!ok)setRun(r=>r??{status:'manual',detail:'選択した内容を Ctrl+C でコピーしてください。'})
  }
  const noRunReason=demo?'サンプルでは実行できません。実際のリポジトリを登録してください。':
    !configured?'Orca CLI 未設定。コピーしてお使いください。':'外部ノードは読み取り専用です。'
  return <aside className="inspector" aria-label="対象と実装依頼">
    <div className="detail" ref={info}>
      <div className="section-title"><span>選択中の対象</span><span className="index-tag">{levelNames[path.length-1]??'詳細'}</span></div>
      <div className="scope-line">{path.map((p,i)=><span key={p.id}>{i>0&&<ChevronRight/>}<button onClick={()=>go(focus(ix,p.id))}>{p.label}</button></span>)}</div>
      <div className={'detail-name '+tone}><div><Icon size={22}/></div><h2>{n.label}</h2></div>
      {n.description&&<p className="desc">{n.description}</p>}
      {!!kids.length&&<section><h3><Map/>{n.kind==='app'?'レイヤー':'機能'}<span>{kids.length}</span></h3>
        <div className="kids">{kids.map(k=>{const {Icon,tone}=theme(k);return <button key={k.id} className={tone} onClick={()=>go(focus(ix,k.id))}>
          <Icon/><span>{k.label}</span><ChevronRight/></button>})}</div></section>}
      <section><h3><FileCode2/>関連パス<span>{n.paths?.length??0}</span></h3>
        {n.paths?.length?n.paths.map(p=><div key={p} className="file" title={p}><CodeXml/>{p}</div>):<p className="desc">パスの指定なし</p>}</section>
      <section><h3><Link2/>依存関係</h3>
        <div className="relation"><span>入力元</span><Chips ids={incoming} ix={ix} go={go}/></div>
        <div className="relation"><span>出力先</span><Chips ids={outgoing} ix={ix} go={go}/></div>
      </section>
    </div>
    <div className="compose">
      <h3><MessageSquareText/>実装依頼 <span className="orca">ORCA</span></h3>
      <div className="inputbox">
        <div className="target"><Orbit/>{scope}</div>
        <textarea aria-label="実装依頼" value={text} rows={3} placeholder="この対象に何を実装しますか？" onChange={e=>setDrafts({...drafts,[selected]:e.target.value})}
          onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void preview()}}}/>
        <div className="input-actions"><span>Ctrl + Enter</span><button className="primary" disabled={!text.trim()||busy||running} onClick={preview}>{busy?<Loader2 className="spin"/>:<Sparkles/>}プロンプトを確認</button></div>
      </div>
      {error&&<p className="failure" role="alert">{error}</p>}
      {review && <button className="previous" onClick={()=>dialog.current?.showModal()}><Terminal/>{run?resultNames[run.status]??'状態を確認':'直近のプレビュー'} · {review.scope}<ArrowRight/></button>}
    </div>
    <dialog ref={dialog} aria-label="Orcaに渡すプロンプト" onClose={()=>setConfirm(false)}>
      <div className="modal-head"><span><Command/> Orca に渡す内容</span><button className="square" aria-label="閉じる" onClick={()=>dialog.current?.close()}><X/></button></div>
      {review&&<div className="review">
        <div className="target"><Orbit/>{review.scope}</div>
        <textarea ref={area} aria-label="生成されたプロンプト" readOnly value={review.prompt}/>
        {run&&<div role="status" className={'run '+(run.error?'failure':'')}>
          {running&&<Loader2 className="spin"/>} {resultNames[run.status]??'確認'} {run.status==='preview'?' · 実行なし':''}
          {(run.output||run.error||run.detail)&&<pre>{[run.detail,run.output,run.error].filter(Boolean).join('\n')}</pre>}
        </div>}
        <div className="modal-actions"><button className="secondary" onClick={copy}>{copied?<Check/>:<Clipboard/>}{copied?'コピー済み':'コピー'}</button>
          <button className="secondary" disabled={running||busy} onClick={()=>dispatch(false)}>ドライラン</button>
          {review.canRun&&!confirm&&<button disabled={busy||running||!!run?.jobId} className="primary" onClick={()=>setConfirm(true)}><Send/>Orca で実行…</button>}
        </div>
        {review.canRun ? confirm&&<div className="confirm">
          <p>Orca が対象リポジトリを変更する可能性があります。選択範囲は指示であり、書き込み制限ではありません。</p>
          <button className="secondary" onClick={()=>setConfirm(false)}>戻る</button>
          <button className="primary" disabled={busy||running} onClick={()=>dispatch(true)}>この内容で実行する</button>
        </div>:<p className="notice">{noRunReason}</p>}
      </div>}
    </dialog>
  </aside>
}
function App(){
  const [graph,setGraph]=useState<Graph|null>(null)
  const [entry,setEntry]=useState<Entry>({parent:null,selected:''}),[error,setError]=useState(''),[loading,setLoading]=useState(true)
  const ix=useMemo(()=>indexGraph(graph??{nodes:[],edges:[],orca:{configured:false}}),[graph])
  const go=useCallback((next:Entry)=>setEntry(next),[])
  const load=useCallback(async()=>{
    setLoading(true);setError('')
    try{
      const g=await api<Graph>('graph'), index=indexGraph(g)
      setEntry(prev=>focus(index,prev.selected));setGraph(g)
    }catch(e){setError(problem(e))}
    finally{setLoading(false)}
  },[])
  useEffect(()=>{void load()},[load])
  const status=graph?.demo?'サンプル':graph?.orca.configured?'Orca 接続設定済み':'コピーのみ'
  return <div className="shell">
    <header className="header">
      <div className="brand"><span><Waymark/></span>Dev Atlas</div>
      <div className="divider"/><span className="subtitle">開発マップ</span>
      <Picker ix={ix} go={go}/>
      <div className={'status '+(graph?.demo?'demo':'')}><i/>{loading?'読込中':error?'読込エラー':status}</div>
      <button className="square" aria-label="構成を再読み込み" title="構成を再読み込み" disabled={loading} onClick={load}><RefreshCw className={loading?'spin':''}/></button>
    </header>
    {error&&<div className="banner" role="alert">{error}　<button onClick={load}>再試行</button></div>}
    {!!graph?.warnings?.length&&<details className="banner"><summary>読み込み時の注意 ({graph.warnings.length})</summary>{graph.warnings.map((w,i)=><div key={i}>{w}</div>)}</details>}
    {graph&&ix.items.has(entry.selected)?<div className="work">
      <Canvas ix={ix} entry={entry} go={go}/>
      <Inspector ix={ix} entry={entry} go={go} configured={graph.orca.configured} demo={!!graph.demo}/>
    </div>:<div className="empty">{loading?<><Loader2 className="spin"/>構成を読み込み中…</>:error?'サーバーの起動状態を確認してください。':'構成ファイルにアプリを登録し、再読み込みしてください。'}</div>}
  </div>
}
function Waymark(){return <svg viewBox="0 0 28 28" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M7 20 14 7l7 13M7 20h14"/>{[[7,20],[14,7],[21,20]].map(([x,y])=><circle key={x} cx={x} cy={y} r="3" fill="#5ce4c3"/>)}</svg>}
createRoot(document.getElementById('root')!).render(<App/>)
