import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

async function page(svg,run){
  const browser=await createBrowser({spareRenderer:false});
  try{
    const source='<!doctype html><style>body{margin:0;background:white}</style><svg id="scene" width="120" height="60">'+svg+'</svg>';
    await browser.context.navigate('data:text/html,'+encodeURIComponent(source));
    const {CanvasKit:kit}=await loadGraphics();
    async function pixel(x,y){
      const image=kit.MakeImageFromEncoded(Buffer.from(await browser.context.screenshot({format:'png'}),'base64'));
      try{return Array.from(image.readPixels(x,y,{width:1,height:1,colorType:kit.ColorType.RGBA_8888,
        alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB}));}
      finally{image.delete();}
    }
    await run(code=>browser.context.evaluate(code),pixel,(x,y)=>browser.context.click(x,y));
  }finally{await browser.close();}
}

test('SVG transform animations keep held matrices live and read-only across seeks and base edits',async()=>{
  await page('<rect width="10" height="10" transform="translate(5 0)" fill="red">'+
    '<animateTransform attributeName="transform" type="translate" from="10" to="70" '+
    'additive="sum" dur="4s"/></rect>',async(evaluate,pixel)=>{
    expect(await evaluate(`(()=>{
      const r=document.querySelector('rect'),s=document.querySelector('svg');
      s.pauseAnimations();s.setCurrentTime(1);
      const {baseVal:b,animVal:a}=r.transform,m=a[1].matrix;
      let error;try{m.e=7}catch(e){error=e.name}
      const out=[a.length,b.length,m.e,error];
      b[0].setTranslate(10,0);
      s.setCurrentTime(2);
      return out.concat(r.getAttribute('transform'),a[0].matrix.e,a[1].matrix===m,m.e,r.getCTM().e);
    })()`)).toEqual([2,1,25,'NoModificationAllowedError','translate(10 0)',10,true,40,50]);
    expect(await pixel(55,5)).toEqual([255,0,0,255]);
    expect(await evaluate(`(()=>{
      const r=document.querySelector('rect');
      document.querySelector('svg').setCurrentTime(5);
      return [r.transform.animVal.length,r.getCTM().e];
    })()`)).toEqual([1,10]);
  });
},30000);

test('SVG motion follows a referenced shape, separate from transform lists and local geometry',async()=>{
  await page('<line id="route" x2="80" display="none"/>'+
    '<rect width="10" height="10" transform="translate(5 5)" fill="red">'+
    '<animateMotion dur="4s" fill="freeze"><mpath href="#route"/></animateMotion></rect>',
    async(evaluate,pixel,click)=>{
      expect(await evaluate(`(()=>{
        const s=document.querySelector('svg'),r=document.querySelector('rect');
        window.hits=0;r.onclick=()=>window.hits++;
        s.pauseAnimations();s.setCurrentTime(2);
        return [r.getCTM().e,s.getBBox().x,r.getBBox().x,r.getAttribute('transform'),
          r.transform.animVal.numberOfItems,r.transform.animVal.getItem(0).matrix.e];
      })()`)).toEqual([45,45,0,'translate(5 5)',1,5]);
      expect(await pixel(49,9)).toEqual([255,0,0,255]);
      expect(await pixel(9,9)).toEqual([255,255,255,255]);
      await click(9,9);await click(49,9);
      expect(await evaluate('window.hits')).toBe(1);
      expect(await evaluate(`(()=>{
        document.querySelector('line').setAttribute('x2','40');
        document.querySelector('svg').setCurrentTime(2);
        return document.querySelector('rect').getCTM().e;
      })()`)).toBe(25);
    });
},30000);

test('SVG motion samples key points and rotates along the tangent even at a frozen endpoint',async()=>{
  await page('<rect width="8" height="10"><animateMotion path="M10 0 V40" rotate="auto" '+
    'keyPoints="0;0.75;1" keyTimes="0;0.5;1" calcMode="linear" dur="4s" fill="freeze"/></rect>',
    async evaluate=>{
      expect(await evaluate(`(()=>{
        const s=document.querySelector('svg'),r=document.querySelector('rect');
        s.pauseAnimations();
        return [2,5].map(t=>{
          s.setCurrentTime(t);
          const m=r.getCTM();
          return [m.a,m.b,m.e,m.f].map(v=>Math.round(v));
        });
      })()`)).toEqual([[0,1,10,30],[0,1,10,40]]);
    });
},30000);

test('SVG seeking updates painted geometry and held read-only animVal without mutating the base',async()=>{
  await page('<rect id="box" width="10" height="40" fill="red"><animate id="anim" attributeName="width" from="10" to="110" dur="4s" fill="freeze"/></rect>',async (evaluate,pixel)=>{
    await evaluate(`window.s=document.querySelector('svg');window.b=document.querySelector('rect');
      window.a=document.querySelector('animate');window.w=b.width.animVal;s.pauseAnimations();s.setCurrentTime(0)`);
    expect(await pixel(35,10)).toEqual([255,255,255,255]);
    expect(await evaluate(`(()=>{
      const observer=new MutationObserver(()=>{});observer.observe(b,{attributes:true});
      s.setCurrentTime(2);
      let error;try{w.value=9;}catch(e){error=e.name;}
      return [s.getCurrentTime(),s.animationsPaused(),a.getStartTime(),a.getSimpleDuration(),a.getCurrentTime(),
        w.value,b.width.baseVal.value,b.getAttribute('width'),observer.takeRecords().length,error];
    })()`)).toEqual([2,true,0,4,2,60,10,'10',0,'NoModificationAllowedError']);
    expect(await pixel(35,10)).toEqual([255,0,0,255]);
    expect(await pixel(80,10)).toEqual([255,255,255,255]);
    expect(await evaluate('s.setCurrentTime(5);w.value')).toBe(110);
    expect(await pixel(80,10)).toEqual([255,0,0,255]);
    expect(await evaluate('s.setCurrentTime(0);w.value')).toBe(10);
    expect(await pixel(35,10)).toEqual([255,255,255,255]);
  });
},30000);

test('SVG interval, accumulation, invalid values, dynamic targets and removal',async()=>{
  await page('<rect id="box" width="10" height="20"/><rect id="other" width="16" height="10"/>'+
    '<animate href="#box" attributeName="width" values="0;30;20" additive="sum" accumulate="sum" dur="2s" repeatCount="3" fill="freeze"/>',
    async evaluate=>{
      expect(await evaluate(`(()=>{
        const svg=document.querySelector('svg'),r=document.querySelectorAll('rect'),a=document.querySelector('animate');
        svg.pauseAnimations();
        const first=r[0].width.animVal,second=r[1].width.animVal;
        const result=[];
        for(const t of [1,3,6]){svg.setCurrentTime(t);result.push(first.value);}
        a.setAttribute('href','#other');svg.setCurrentTime(3);result.push(first.value,second.value);
        a.setAttribute('values','10;bad;20');svg.setCurrentTime(1);result.push(second.value);
        a.setAttribute('values','1;11');svg.setCurrentTime(1);result.push(second.value);
        a.remove();svg.setCurrentTime(1);result.push(second.value);
        return result;
      })()`)).toEqual([40,60,70,10,66,16,22,16]);
    });
},30000);

test('SVG seek events compare active intervals and preserve queue order',async()=>{
  await page('<rect width="10" height="10"><animate attributeName="x" from="0" to="10" dur="1s" repeatCount="2" begin="3s;8s"/></rect>',async evaluate=>{
    const result=await evaluate(`(async()=>{
      const svg=document.querySelector('svg'),a=document.querySelector('animate'),events=[];
      svg.pauseAnimations();
      for(const type of ['beginEvent','repeatEvent','endEvent'])a.addEventListener(type,e=>events.push([e.type,e.isTrusted]));
      const seek=t=>new Promise(resolve=>{svg.setCurrentTime(t);setTimeout(resolve,20);});
      await seek(3.5);await seek(4.5);await seek(8.25);await seek(1);
      return events;
    })()`);
    expect(result).toEqual([['beginEvent',true],['endEvent',true],['beginEvent',true],['endEvent',true]]);
  });
},30000);

test('SVG geometry distinguishes local geometry, ancestor coordinate spaces and independent snapshots',async()=>{
  await page('<g transform="translate(20 5)"><a><rect x="1" y="2" width="10" height="20" transform="scale(2)"/></a></g>',
    async evaluate=>{
      const data=await evaluate(`(()=>{
        const group=document.querySelector('g'),a=document.querySelector('a'),box=document.querySelector('rect');
        const rect=box.getBBox(),matrix=box.getCTM(),screen=box.getScreenCTM();
        const bounds=node=>{const b=node.getBBox();return [b.x,b.y,b.width,b.height]};
        const result=[rect instanceof SVGRect,matrix instanceof SVGMatrix,a instanceof SVGAElement,
          bounds(box),bounds(group),bounds(a),[matrix.a,matrix.d,matrix.e,matrix.f],[screen.e,screen.f]];
        box.setAttribute('width','30');matrix.e=55;result.push(rect.width,box.getCTM().e,bounds(group));
        return result;
      })()`);
      expect(data).toEqual([true,true,true,[1,2,10,20],[2,4,20,40],[2,4,20,40],[2,2,20,5],[20,5],10,20,[2,4,60,40]]);
    });
},30000);

test('SVG instance times follow event bases, offsets and SMIL sync sources', async()=>{
  await page('<rect id="r" width="10" height="20">'+
    '<set id="a" attributeName="x" begin="r.go" to="8" dur="2s"/>'+
    '<set id="b" attributeName="width" begin="a.begin+0.5s" to="30"/>'+
    '<set id="c" attributeName="height" begin="a.endEvent" to="45"/></rect>', async evaluate=>{
    expect(await evaluate(`(async()=>{
      const s=document.querySelector('svg'),r=document.querySelector('rect'),events=[];
      s.pauseAnimations();s.setCurrentTime(0);
      for(const item of document.querySelectorAll('set'))item.onbegin=()=>events.push(item.id);
      const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
      r.dispatchEvent(new Event('go'));await wait();
      const widths=[r.width.animVal.value];s.setCurrentTime(.5);await wait();widths.push(r.width.animVal.value);
      s.setCurrentTime(3);await wait();return [widths,r.height.animVal.value,events];
    })()`)).toEqual([[10,30],45,['a','b','c']]);
  });
},30000);

test('SVG syncbase cycles use interval boundaries while paused and when rewinding',async()=>{
  await page('<rect width="10" height="10">'+
    '<set id="one" attributeName="x" begin="0;two.end" to="50" dur="1s"/>'+
    '<set id="two" attributeName="y" begin="one.end" to="20" dur="1s"/></rect>',async evaluate=>{
    expect(await evaluate(`(()=>{
      const s=document.querySelector('svg'),r=document.querySelector('rect');
      s.pauseAnimations();
      return [0,1,2.25,71,70.2,3,0].map(t=>{
        s.setCurrentTime(t);return [r.x.animVal.value,r.y.animVal.value];
      });
    })()`)).toEqual([[50,0],[0,20],[50,0],[0,20],[50,0],[0,20],[50,0]]);
  });
},30000);

test('SVG presentation animations paint the computed value and preserve important and base declarations',async()=>{
  await page('<rect width="40" height="40" fill="red" style="color:blue">'+
    '<animate attributeName="fill" from="currentColor" to="lime" dur="4s"/></rect>'+
    '<rect x="40" width="40" height="40" style="fill:purple!important"><set attributeName="fill" to="red"/></rect>'+
    '<rect x="80" width="40" height="40" fill="black">'+
    '<animate attributeName="fill" from="black" to="rgb(1,1,1)" additive="sum" dur="5s"/>'.repeat(3)+'</rect>',
    async(evaluate,pixel)=>{
      expect(await evaluate(`(()=>{
        const s=document.querySelector('svg'),rects=document.querySelectorAll('rect');
        s.pauseAnimations();s.setCurrentTime(2);
        return [[...rects].map(r=>getComputedStyle(r).fill),rects[0].getAttribute('fill')];
      })()`)).toEqual([['rgb(0, 128, 128)','rgb(128, 0, 128)','rgb(1, 1, 1)'],'red']);
      expect(await pixel(10,10)).toEqual([0,128,128,255]);
      expect(await pixel(50,10)).toEqual([128,0,128,255]);
      await evaluate('document.querySelector("svg").setCurrentTime(5)');
      expect(await pixel(10,10)).toEqual([255,0,0,255]);
    });
},30000);

test('SVG geometry uses CSS lengths, while attributes retain their unitless length and animVal',async()=>{
  await page('<rect x="5" width="10" height="40" rx="-20" fill="navy" style="x:25%;width:calc(10% + 8px)"/>'+
    '<circle cx="-2" cy="50%" r="-5"/>',async(evaluate,pixel)=>{
    expect(await evaluate(`(()=>{
      const rect=document.querySelector('rect'),circle=document.querySelector('circle');
      const a=getComputedStyle(rect),b=getComputedStyle(circle),box=rect.getBBox();
      return [a.x,a.width,a.rx,b.cx,b.cy,b.r,box.x,box.width,rect.x.baseVal.value,rect.x.animVal.value,
        circle.r.baseVal.value,circle.getAttribute('r'),CSS.supports('x','-15%'),CSS.supports('r','-5px'),
        CSS.supports('cx','15'),CSS.supports('cx','-15px')];
    })()`)).toEqual(['25%','20px','auto','-2px','50%','0px',30,20,5,5,0,'-5',true,false,false,true]);
    expect(await pixel(8,20)).toEqual([255,255,255,255]);
    expect(await pixel(35,20)).toEqual([0,0,128,255]);
    expect(await evaluate(`(()=>{
      const rect=document.querySelector('rect');
      rect.style.x='5';const x=rect.style.x;
      rect.style.removeProperty('x');return [x,rect.getBBox().x,getComputedStyle(rect).x];
    })()`)).toEqual(['25%',5,'5px']);
    expect(await pixel(8,20)).toEqual([0,0,128,255]);
  });
},30000);

test('SVG hit testing targets painted shapes under transforms, clips and pointer-events',async()=>{
  await page('<defs><clipPath id="half"><rect width="15" height="30"/></clipPath></defs>'+
    '<rect id="base" width="120" height="60" fill="yellow"/>'+
    '<g transform="translate(10 10)"><rect id="top" width="30" height="30" fill="blue" clip-path="url(#half)"/></g>'+
    '<rect id="cover" width="100" height="50" fill="none" pointer-events="visiblePainted"/>',
    async(evaluate,pixel,click)=>{
      expect(await evaluate(`(()=>{
        window.clicked=[];
        const s=document.querySelector('svg');
        s.addEventListener('click',e=>clicked.push(e.target.id));
        return [document.elementFromPoint(15,15).id,document.elementFromPoint(35,15).id,
          document.elementsFromPoint(15,15).slice(0,3).map(e=>e.id)];
      })()`)).toEqual(['top','base',['top','base','scene']]);
      await click(15,15);await click(35,15);
      await evaluate('document.getElementById("cover").style.pointerEvents="fill"');
      await click(15,15);
      expect(await evaluate('clicked')).toEqual(['top','base','cover']);
      expect(await pixel(15,15)).toEqual([0,0,255,255]);
      expect(await pixel(35,15)).toEqual([255,255,0,255]);
    });
},30000);

test('SVG geometry API and painted dashes share path length and non-scaling stroke',async()=>{
  await page('<path d="M5 20h100" stroke="blue" stroke-width="6" stroke-dasharray="10" pathLength="50"/>'+
    '<g transform="scale(4)"><rect x="10" y="9" width="10" height="5" fill="none" stroke="red" stroke-width="4" vector-effect="non-scaling-stroke"/></g>',
    async(evaluate,pixel)=>{
      expect(await evaluate(`(()=>{
        const p=document.querySelector('path'),r=document.querySelector('rect'),pt=p.getPointAtLength(25);
        return [p.getTotalLength(),pt.x,pt.y,p.isPointInStroke({x:20,y:20}),p.isPointInStroke({x:35,y:20}),
          r.isPointInStroke({x:9.75,y:10}),r.isPointInStroke({x:9,y:10}),r.isPointInFill({x:15,y:10}),
          document.elementFromPoint(39,42).localName,document.elementFromPoint(36,42).localName];
      })()`)).toEqual([100,30,20,true,false,true,false,true,'rect','svg']);
      expect(await pixel(20,20)).toEqual([0,0,255,255]);
      expect(await pixel(35,20)).toEqual([255,255,255,255]);
      expect(await pixel(39,42)).toEqual([255,0,0,255]);
      expect(await pixel(36,42)).toEqual([255,255,255,255]);
      expect(await evaluate(`(()=>{
        const r=document.createElementNS('http://www.w3.org/2000/svg','rect');
        r.setAttribute('width','30');r.setAttribute('height','10');
        const p=r.getPointAtLength(45);
        return [r.getTotalLength(),p.x,p.y];
      })()`)).toEqual([80,25,10]);
    });
},30000);

test('base path segments, sampled d, measured geometry and painted pixels stay distinct',async()=>{
  await page('<path id="route" fill="red" d="M0 0 H10 V20 H0 Z"><animate attributeName="d" '+
    'from="M0 0 H10 V20 H0 Z" to="M0 0 h90 v20 h-90 Z" dur="4s" fill="freeze"/></path>',async(run,pixel)=>{
    expect(await run(`(()=>{
      const svg=document.querySelector('svg'),p=document.getElementById('route');
      svg.pauseAnimations();svg.setCurrentTime(2);
      const data=p.getPathData(),position=p.getPathSegmentAtLength(15);
      data[1].values[0]=77;
      return [getComputedStyle(p).d,p.getTotalLength(),p.getPathData()[1].values[0],
        position.type,position.values[0],data instanceof Array,data[0].values instanceof Array,
        Object.getPrototypeOf(position)===Object.prototype];
    })()`)).toEqual(['path("M 0 0 h 50 v 20 h -50 Z")',140,10,'V',20,true,true,true]);
    expect(await pixel(45,10)).toEqual([255,0,0,255]);
    expect(await pixel(55,10)).toEqual([255,255,255,255]);
    expect(await run(`(()=>{
      const p=document.getElementById('route');
      p.style.setProperty('d','path("M0 0H20V20H0Z")','important');
      p.setPathData([{type:'M',values:[1,2]},{type:'L',values:new Float32Array([3,4])},
        {type:'Z',values:[100]}]);
      return [p.getAttribute('d'),getComputedStyle(p).d,p.getTotalLength()];
    })()`)).toEqual(['M 1 2 L 3 4','path("M 0 0 H 20 V 20 H 0 Z")',80]);
    expect(await pixel(45,10)).toEqual([255,255,255,255]);
  });
},30000);

test('marker orientation and enumerated attributes expose sampled values only on animVal',async()=>{
  await page(`<defs>
    <marker id="tip" orient="10deg"><animate attributeName="orient" from="0deg" to="200grad" dur="4s"/>
      <set attributeName="orient" to="auto-start-reverse" begin="4s" dur="2s"/></marker>
    <filter><feBlend id="blend" mode="screen"><animate attributeName="mode" values="normal;multiply;screen" dur="3s" fill="freeze"/></feBlend>
      <feConvolveMatrix id="conv" preserveAlpha="false"><animate attributeName="preserveAlpha" from="false" to="true" dur="4s"/></feConvolveMatrix>
      <feMorphology id="morph" operator="dilate"><set attributeName="operator" to="over"/></feMorphology></filter>
    </defs>`,async evaluate=>{
    expect(await evaluate(`(()=>{
      const root=document.querySelector('svg'),tip=document.getElementById('tip'),angle=tip.orientAngle.animVal;
      const blend=document.getElementById('blend').mode,alpha=document.getElementById('conv').preserveAlpha;
      root.pauseAnimations();
      root.setCurrentTime(1.5);
      const first=[blend.baseVal,blend.animVal,alpha.animVal,document.getElementById('morph').operator.animVal];
      root.setCurrentTime(2); first.push(alpha.animVal);
      root.setCurrentTime(3);
      const last=[angle.value,angle.unitType,angle.valueInSpecifiedUnits,alpha.baseVal,alpha.animVal];
      root.setCurrentTime(5);
      const keyword=[tip.orientType.animVal,tip.orientType.baseVal,angle.value,tip.orientAngle.baseVal.value];
      root.setCurrentTime(7);
      return [...first,...last,...keyword,tip.getAttribute('orient'),angle.value,angle===tip.orientAngle.animVal];
    })()`)).toEqual([3,2,false,2,false,135,4,150,false,true,3,2,0,10,'10deg',10,true]);
  });
});

test('gradient spread animation changes sampled pixels without writing to the attribute',async()=>{
  await page(`<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x2="20" spreadMethod="pad">
    <stop stop-color="red"/><stop offset="1" stop-color="blue"/>
    <animate attributeName="spreadMethod" values="pad;repeat" dur="4s" fill="freeze"/>
    </linearGradient></defs><rect width="100" height="40" fill="url(#g)"/>`,async(evaluate,pixel)=>{
    await evaluate(`window.s=document.querySelector('svg');s.pauseAnimations();s.setCurrentTime(1)`);
    expect(await pixel(42,20)).toEqual([0,0,255,255]);
    expect(await evaluate(`s.setCurrentTime(3);const grad=document.getElementById('g');
      [grad.spreadMethod.baseVal,grad.spreadMethod.animVal,grad.getAttribute('spreadMethod')]`)).toEqual([1,3,'pad']);
    expect((await pixel(42,20))[0]).toBeGreaterThan(180);
  });
});

test('SMIL coordinate lists keep held animVal items live and independent of base edits',async()=>{
  await page(`<text x="0 40" y="38" rotate="0 0" font-size="10px">AB
    <animate attributeName="x" from="0px 4em" to="50% 100%" dur="4s"/>
    <animate attributeName="rotate" from="0 0" by="40 80" dur="4s"/></text>
    <defs><filter><feGaussianBlur stdDeviation="2">
      <animate attributeName="stdDeviation" from="2" to="6 8" dur="4s"/>
    </feGaussianBlur></filter></defs>`,async evaluate=>{
    expect(await evaluate(`(()=>{
      const s=document.querySelector('svg'),text=document.querySelector('text'),blur=document.querySelector('feGaussianBlur');
      s.pauseAnimations();s.setCurrentTime(0);
      const x=text.x.animVal[0],second=text.x.animVal[1],angle=text.rotate.animVal[1];
      s.setCurrentTime(2);
      const values=[x.value,x.unitType,second.value,angle.value,blur.stdDeviationX.animVal,blur.stdDeviationY.animVal];
      text.x.baseVal[0].value=15;
      values.push(x.value,text.x.baseVal[0].value);
      s.setCurrentTime(3);
      values.push(x.value,x.unitType,angle.value,x===text.x.animVal[0]);
      try{x.value=42}catch(e){values.push(e.name)}
      s.setCurrentTime(5);
      return values.concat([x.value,angle.value,blur.stdDeviationY.animVal]);
    })()`)).toEqual([30,5,80,40,4,5,30,15,45,2,60,true,'NoModificationAllowedError',15,0,2]);
  });
});

test('sampled polygon points and viewBox affect geometry and paint without rewriting source',async()=>{
  await page(`<animate attributeName="viewBox" from="0 0 120 60" to="20 0 120 60" dur="4s"/>
    <polygon points="10,10 30,10 30,40 10,40" fill="red">
      <animate attributeName="points" by="0 0 60 0 60 0 0 0" dur="4s"/></polygon>`,async(evaluate,pixel)=>{
    await evaluate(`window.s=document.querySelector('svg');window.p=document.querySelector('polygon');
      s.pauseAnimations();s.setCurrentTime(0);window.a=p.animatedPoints[1];window.box=s.viewBox.animVal`);
    expect(await pixel(40,20)).toEqual([255,255,255,255]);
    expect(await evaluate(`s.setCurrentTime(2);
      [a.x,box.x,p.points[1].x,p.getBBox().width,p.getAttribute('points'),s.hasAttribute('viewBox')]`))
      .toEqual([60,10,30,50,'10,10 30,10 30,40 10,40',false]);
    expect(await pixel(40,20)).toEqual([255,0,0,255]);
    expect(await pixel(55,20)).toEqual([255,255,255,255]);
  });
});
