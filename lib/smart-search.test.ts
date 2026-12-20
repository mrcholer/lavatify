import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalogue } from './music';
import { demoMatches } from './discovery';
import { correctionFor, normalizeSearch, ranked, rememberSearch, sameSong, score, topResult, uniqueSongs } from './smart-search';

test('smart matching folds accents and punctuation without dropping Unicode letters',()=>{
  assert.equal(normalizeSearch('  Beyoncé — DÉJÀ Vu!  '),'beyonce deja vu');
  assert.equal(normalizeSearch('العَرَبِيَّة'),'العربية');
  assert.equal(normalizeSearch('夜の音楽'), '夜の音楽');
  assert.equal(score('beyonce',{id:'a',name:'Beyoncé'}),100);
  assert.equal(score('.....',catalogue[0]),0);
});

test('local results support word order, artist and title fragments, and small typos',()=>{
  for (const query of ['Mira Night','windows mira','nitee windows','windwos','Windos','Nighht','Nigt','night wind','Sol Night Win']) {
    const results=demoMatches(query);
    if(query==='nitee windows')assert.deepEqual(results,[]);
    else assert.equal(results[0]?.id,'demo-2',query);
  }
  assert.deepEqual(demoMatches('sol tide'),[]);
  assert.deepEqual(demoMatches('mra'),[]);
  assert.equal(demoMatches('golden hour again')[0].id,'demo-3');
});

test('exact artist or album outranks partial songs, preserving provider order for ties',()=>{
  const artist={id:'a',name:'Mira Sol'};
  const album={id:'b',title:'Night',artist:artist.name};
  const data={tracks:[catalogue[1]],artists:[artist],albums:[album]};
  assert.equal(topResult('mira sol',data),artist);
  assert.equal(topResult('Night',data),album);
  assert.equal(topResult('Night windows',data),catalogue[1]);
  assert.deepEqual(ranked('mira',[catalogue[5],catalogue[1]]),[catalogue[5],catalogue[1]]);
  assert.deepEqual(ranked('night windows',[catalogue[5],catalogue[1]]),[catalogue[1],catalogue[5]]);
});

test('same recording across providers is shown once while live versions remain',()=>{
  const a={...catalogue[0],isrc:'ABC123'}, b={...a,id:'alt',isrc:'abc123'}, c={...b,id:'live',title:a.title+' (Live)'};
  const other={...a,id:'other',isrc:undefined};
  assert.deepEqual(uniqueSongs([a,b,c,a,other]),[a,c,other]);
  assert.equal(sameSong(a,b),true);
  assert.equal(sameSong(a,c),false);
  assert.equal(sameSong(a,other),false);
  assert.equal(sameSong(a,null),false);
});

test('search history deduplicates, excludes URLs and keeps the latest eight selections',()=>{
  let history:string[]=[];
  for(let i=0;i<10;i++)history=rememberSearch(history,'Track '+i);
  history=rememberSearch(history,'  TRACK 5  ');
  assert.equal(history.length,8);
  assert.deepEqual(history.slice(0,2),['TRACK 5','Track 9']);
  assert.equal(rememberSearch(history,'https://example.org/secret'),history);
  assert.equal(rememberSearch(history,'   '),history);
});

test('corrections are optional and suppress ambiguous or already valid queries',()=>{
  const results={tracks:[catalogue[1]],artists:[],albums:[]};
  assert.equal(correctionFor('Mria Sol',results),'Mira Sol');
  assert.equal(correctionFor('night windwos',results),'Night windows');
  assert.equal(correctionFor('mira',results),undefined);
  assert.equal(correctionFor('mira night',results),undefined);
  assert.equal(correctionFor('Mira Sol',results),undefined);
  assert.equal(correctionFor('Mira Sal',{...results,artists:[{id:'x',name:'Mira Sam'}]}),undefined);
});
