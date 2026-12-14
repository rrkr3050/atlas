import test from 'node:test'
import assert from 'node:assert/strict'
import {ascend,descend,endpoints,focus,indexGraph,initial,layout,type Graph} from './graph'
const g:Graph={nodes:[
  {id:'a',kind:'app',label:'A'},{id:'b',kind:'app',label:'B'},
  {id:'gui',kind:'layer',parentId:'a',label:'GUI'},
  {id:'api',kind:'layer',parentId:'a',label:'API'},
  {id:'view',kind:'feature',parentId:'gui',label:'View'},
  {id:'service',kind:'feature',parentId:'api',label:'Service'},
],edges:[{source:'view',target:'service'},{source:'service',target:'b'},{source:'a',target:'b'}],orca:{configured:false}}
const ix=indexGraph(g)
test('drill, choose a feature and restore scope on zoom-out',()=>{
  assert.deepEqual(initial(ix),{parent:null,selected:'a'})
  assert.deepEqual(descend(ix,'a'),{parent:'a',selected:'gui'})
  assert.deepEqual(ix.path('view').map(n=>n.id),['a','gui','view'])
  assert.deepEqual(ascend(ix,focus(ix,'view')),focus(ix,'gui'))
  assert.deepEqual(ascend(ix,focus(ix,'gui')),initial(ix))
  assert.equal(descend(ix,'view'),null)
})
test('collapsed links deduplicate and preserve direction',()=>{
  assert.deepEqual(ix.visible(null).edges.map(e=>[e.source,e.target]),[['a','b']])
  assert.deepEqual(ix.visible('a').edges.map(e=>[e.source,e.target]),[['gui','api']])
  assert.deepEqual(ix.neighbors('api'),{incoming:['view'],outgoing:['b']})
  assert.deepEqual(ix.neighbors('a'),{incoming:[],outgoing:['b']})
})
test('unknown selection falls back to a valid root; cyclic ancestry terminates',()=>{
  assert.deepEqual(focus(ix,'missing'),initial(ix))
  const bad=indexGraph({...g,nodes:[{id:'x',kind:'feature',parentId:'x',label:'X'}]})
  assert.equal(bad.path('x').length,1)
})
test('layout keeps positions distinct and connects facing ports',()=>{
  const positions=layout(g.nodes,g.edges)
  assert.equal(new Set([...positions.values()].map(p=>JSON.stringify(p))).size,g.nodes.length)
  assert.deepEqual(endpoints({x:0,y:0},{x:0,y:200}),['bottom','top'])
})
