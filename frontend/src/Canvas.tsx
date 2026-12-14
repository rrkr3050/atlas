import {useMemo, useRef, useState, useCallback, useEffect} from 'react'
import {ReactFlow, ReactFlowProvider, useReactFlow, useViewport, Background, BackgroundVariant, Handle, Position, MarkerType, type Node, type Edge, type NodeProps} from '@xyflow/react'
import {ArrowUpRight, Boxes, Braces, Cable, ChevronLeft, ChevronRight, Database, FileCode2, Focus, Globe2, Layers3, LayoutDashboard, Minus, MousePointer2, Plus, Server, SquareStack, Waypoints} from 'lucide-react'
import {ascend, descend, endpoints, focus, layout, type Entry, type Item, type Index} from './graph'
export const levelNames=['アプリ','レイヤー','機能']
export const typeNames={app:'アプリ',layer:'レイヤー',feature:'機能',external:'外部連携'}
export function theme(n: Item) {
  const hint=((n.layerType??'')+' '+n.label).toLowerCase()
  if(n.kind==='app') return {Icon:Boxes, tone:'mint'}
  if(/storage|データ|db\b|sqlite|postgres|ストレージ/.test(hint)) return {Icon:Database,tone:'gold'}
  if(n.kind==='external'||/外部|integration|external/.test(hint)) return {Icon:Globe2, tone:'lilac'}
  if(/front|gui|画面|ui\b/.test(hint)) return {Icon:LayoutDashboard,tone:'sky'}
  if(/back|server|api|サーバ/.test(hint)) return {Icon:Server,tone:'mint'}
  if(n.kind==='feature') return {Icon:Braces,tone:'sky'}
  return {Icon:SquareStack,tone:'sky'}
}
type Card = Node<{item:Item; count:number; active:boolean; open:()=>void; choose:()=>void},'card'>
const ports=[Position.Top,Position.Left,Position.Right,Position.Bottom]
function CardNode({data}:NodeProps<Card>){
  const {item,count,active,choose,open}=data
  const {Icon,tone}=theme(item)
  return <div className={'node '+tone+(active?' active':'')} data-node-id={item.id}>
    {ports.map(p=><Handle type="source" key={p} position={p} id={p} isConnectable={false} />)}
    {ports.map(p=><Handle type="target" key={p+'-in'} position={p} id={p+'-in'} isConnectable={false} />)}
    <button className="node-main" aria-pressed={active} onClick={choose} title={item.label}>
      <span className="node-tag"><Icon size={17}/>{typeNames[item.kind]}</span>
      <span className="node-name">{item.label}</span>
      <span className="node-foot">{count ? <><Layers3/>{count} {item.kind==='app'?'レイヤー':'機能'}</> :
        item.paths?.length ? <><FileCode2/>{item.paths.length} パス</> : <><Cable/>接続先</>}</span>
    </button>
    {count>0 && <button className="drill" onClick={e=>{e.stopPropagation();open()}} onDoubleClick={e=>e.stopPropagation()} aria-label={item.label+'の内側を表示'} title="内側を表示"><ArrowUpRight size={17}/></button>}
  </div>
}
const nodeTypes={card:CardNode}
type Props={ix:Index;entry:Entry;go:(v:Entry)=>void}
const fitOptions={padding:.15,minZoom:.065,maxZoom:1.12}
function Network({ix,entry,go}:Props){
  const {parent,selected}=entry
  const depth=ix.path(parent).length
  const rf=useReactFlow<Card,Edge>()
  const {zoom}=useViewport()
  const wheel=useRef({dy:0,t:0,lock:0})
  const stage=useRef<HTMLDivElement>(null)
  const [hint,setHint]=useState('')
  const branch=ix.path(selected)
  const {nodes,edges}=useMemo(()=>{
    const screen=ix.visible(parent),positions=layout(screen.nodes,screen.edges)
    const nodes:Card[]=screen.nodes.map(item=>({
      id:item.id,type:'card',position:positions.get(item.id)!,ariaLabel:item.label,
      data:{item,count:ix.children.get(item.id)?.length??0,active:selected===item.id,
        choose:()=>go(focus(ix,item.id)),open:()=>{const next=descend(ix,item.id);if(next)go(next)}}
    }))
    const edges:Edge[]=screen.edges.map(({source,target,label},i)=>{
      const [s,t]=endpoints(positions.get(source)!,positions.get(target)!)
      const on=selected===source||selected===target
      const color=on?'#5fdcc0':'#5c7183'
      return {id:'edge-'+i,source,target,sourceHandle:s,targetHandle:t+'-in',
        type:'default',zIndex:on?2:1,
        markerEnd:{type:MarkerType.ArrowClosed,color,width:15,height:15},
        style:{stroke:color,strokeWidth:on?1.9:1.35},ariaLabel:label||source+'→'+target}
    })
    return {nodes,edges}
  },[ix,parent,selected,go])
  const fit=useCallback(()=>{void rf.fitView({...fitOptions,duration:180})},[rf])
  useEffect(()=>{
    const element=stage.current
    if(!element)return
    let timer=0
    const watcher=new ResizeObserver(()=>{clearTimeout(timer);timer=window.setTimeout(fit,100)})
    watcher.observe(element)
    return ()=>{watcher.disconnect();clearTimeout(timer)}
  },[fit,ix,parent])
  useEffect(()=>{
    if(!hint) return
    const t=setTimeout(()=>setHint(''),1800)
    return ()=>clearTimeout(t)
  },[hint])
  function level(target:number) {
    if(target===depth) return
    if(target<depth) go(focus(ix,branch[target].id))
    else {
      let id=selected
      for(let i=depth;i<target;i++) {
        const next=descend(ix,id)
        if(!next){setHint('このノードに下位項目はありません');return}
        id=next.selected
      }
      go(focus(ix,id))
    }
  }
  function canReach(target:number) {
    let id=selected
    for(let i=depth;i<target;i++){
      const next=descend(ix,id)
      if(!next) return false
      id=next.selected
    }
    return true
  }
  function step(dir:number, hovered?:string) {
    const id=hovered??selected
    if(dir>0) {
      const next=descend(ix,id)
      if(next) go(next)
      else void rf.zoomIn({duration:130})
    } else if(zoom>1.22 || !parent) void rf.zoomOut({duration:130})
    else go(ascend(ix,entry))
  }
  return <main className="map" aria-label="アーキテクチャマップ">
    <div className="map-toolbar">
      <div className="row crumb">
        <button className="square" disabled={!parent} aria-label="上の階層" title="上の階層" onClick={()=>go(ascend(ix,entry))}><ChevronLeft/></button>
        <button className="home-link" onClick={()=>level(0)}>全体図</button>
        {ix.path(parent).map((n,i)=><span className="crumb-group" key={n.id}>
          <ChevronRight/><button title={n.label} onClick={()=>level(i+1)}>{n.label}</button>
        </span>)}
      </div>
      <div className="levels" aria-label="表示階層">
        {levelNames.map((name,i)=><button key={name} data-level={i} disabled={!canReach(i)}
          aria-pressed={depth===i} onClick={()=>level(i)}><span>0{i+1}</span>{name}</button>)}
      </div>
    </div>
    <div className="canvas" ref={stage} onWheelCapture={e=>{
      if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))return
      const now=performance.now(), w=wheel.current
      if(now<w.lock)return
      const d=e.deltaY*(e.deltaMode===1?30:e.deltaMode===2?150:1)
      if(now-w.t>230||d*w.dy<0)w.dy=0
      w.t=now;w.dy+=d
      if(Math.abs(w.dy)<55)return
      w.lock=now+480;w.dy=0
      const hit=(e.target as Element).closest<HTMLElement>('[data-node-id]')
      step(d<0?1:-1,hit?.dataset.nodeId)
    }}>
      <ReactFlow<Card,Edge> key={parent??'::root'} nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        minZoom={.04} maxZoom={3} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
        nodesFocusable={false} edgesFocusable={false} zoomOnDoubleClick={false} zoomOnScroll={false} zoomOnPinch={true}
        fitView fitViewOptions={fitOptions} colorMode="dark" onNodeDoubleClick={(_,n)=>n.data.open()}>
        <Background variant={BackgroundVariant.Dots} color="#35424b" gap={24} size={1.35}/>
      </ReactFlow>
      <div className="stage-info"><Waypoints/>{nodes.length} ノード <span>/</span> {edges.length} 接続</div>
      <div className="zoombar">
        <button aria-label="縮小" title="縮小 / 上の階層" onClick={()=>step(-1)}><Minus/></button>
        <button className="zoom-num" title="表示を整える" onClick={fit}>{Math.round(zoom*100)}%</button>
        <button aria-label="拡大" title="拡大 / 下の階層" onClick={()=>step(1)}><Plus/></button>
        <i/><button aria-label="全体を収める" title="全体を収める" onClick={fit}><Focus/></button>
      </div>
      {hint && <div role="status" className="canvas-hint">{hint}</div>}
      <div className="hint"><MousePointer2 size={13}/> クリックで対象を選択　·　ホイールで階層移動　·　Ctrl＋ホイールで倍率調整</div>
    </div>
  </main>
}
export default function Canvas(props:Props){return <ReactFlowProvider><Network {...props}/></ReactFlowProvider>}
