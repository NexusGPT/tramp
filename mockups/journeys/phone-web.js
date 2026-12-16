/* The phone in the web look: the phone follows the web's branding.
   Laid over the approved phone look (phone-look.js): the layouts stay, the web's tokens and parts take over —
   the cool grey ground with the faint glow at the top, white cards, grey initials, dot states with red only for late,
   cyan only for actions and selection, no glass, no coloured tiles, no illustration. Applies to a phone that carries the class wl. */
window.PHONE_WEB=`
.phone.wl.light{--photomu:hsl(217 12% 74%);--bg:hsl(220 17% 94%);--card:hsl(0 0% 100%);--card2:hsl(220 24% 97%);--tx:hsl(225 20% 5%);--mu:hsl(220 10% 38%);--fa:hsl(220 9% 54%);--li:hsl(220 16% 90%);--li2:hsl(220 12% 80%);--chip:hsl(220 17% 93%);
 --pill:hsl(0 0% 100%);--track:hsl(220 17% 93%);--seg:hsl(220 17% 93%);--hero:hsl(0 0% 100%);--heromu:hsl(220 10% 38%);--late:hsl(4 74% 44%);--latebg:hsl(4 80% 96%);--wait:hsl(35 100% 28%);--waitbg:hsl(42 100% 92%);--waittx:hsl(32 100% 20%);--ok:hsl(152 62% 26%);--okbg:hsl(150 60% 92%);
 --cy:hsl(188 93% 70%);--cy2:hsl(190 96% 46%);--inkc:hsl(225 20% 4%);--sel:hsl(220 22% 7%);--seltx:hsl(0 0% 100%);
 --sh1:0 1px 2px hsl(220 40% 20% / .08);--shadow:0 1px 2px hsl(220 40% 20% / .06),0 8px 24px hsl(220 40% 20% / .07);--sh3:0 1px 2px hsl(220 40% 20% / .04),0 16px 40px hsl(220 40% 20% / .16);
 --s1:hsl(222 26% 15%);--s2:hsl(221 17% 33%);--s3:hsl(220 13% 54%);--s4:hsl(220 15% 71%);--s5:hsl(220 18% 85%);
 --aur:radial-gradient(420px 240px at 10% -10%,hsl(188 93% 70% / .5),transparent 70%),radial-gradient(380px 260px at 60% -16%,hsl(247 100% 74% / .26),transparent 70%),radial-gradient(300px 220px at 100% -8%,hsl(336 100% 80% / .24),transparent 70%)}
.phone.wl.dark{--photomu:hsl(217 12% 74%);--bg:hsl(225 22% 4%);--card:hsl(218 17% 9%);--card2:hsl(216 17% 11%);--tx:hsl(216 33% 97%);--mu:hsl(217 10% 64%);--fa:hsl(217 9% 46%);--li:hsl(217 17% 15%);--li2:hsl(217 14% 24%);--chip:hsl(217 17% 15%);
 --pill:hsl(218 17% 9%);--track:hsl(225 22% 6%);--seg:hsl(225 22% 6%);--hero:hsl(218 17% 9%);--heromu:hsl(217 10% 64%);--late:hsl(0 100% 71%);--latebg:hsl(0 45% 14%);--wait:hsl(40 100% 64%);--waitbg:hsl(38 60% 12%);--waittx:hsl(40 100% 78%);--ok:hsl(150 55% 60%);--okbg:hsl(150 40% 12%);
 --cy:hsl(188 93% 70%);--cy2:hsl(190 96% 46%);--inkc:hsl(225 20% 4%);--sel:hsl(216 33% 97%);--seltx:hsl(225 20% 4%);
 --sh1:0 1px 2px hsl(225 60% 1% / .5);--shadow:0 1px 2px hsl(225 60% 1% / .45),0 8px 24px hsl(225 60% 1% / .4);--sh3:0 1px 2px hsl(225 60% 1% / .3),0 16px 40px hsl(225 60% 1% / .55);
 --s1:hsl(216 32% 93%);--s2:hsl(217 17% 73%);--s3:hsl(217 12% 55%);--s4:hsl(217 13% 38%);--s5:hsl(217 16% 25%);
 --aur:radial-gradient(420px 240px at 10% -10%,hsl(188 93% 70% / .22),transparent 70%),radial-gradient(380px 260px at 60% -16%,hsl(247 100% 74% / .2),transparent 70%),radial-gradient(300px 220px at 100% -8%,hsl(336 100% 70% / .12),transparent 70%)}
.wl .blobs,.wl .glow,.wl .v1 .hero .obj{display:none!important}
.wl .screen{background:var(--bg)!important}
.wl .screen::before{content:"";position:absolute;left:0;right:0;top:0;height:320px;background:var(--aur);opacity:.45;pointer-events:none;z-index:0}
/* cards: one white card, one shadow, one radius */
.wl .night:not(.pho),.wl .dcard:not(.pho),.wl .v1 .hero,.wl .k,.wl .cardrow,.wl .card,.wl .appr,.wl .ft2,.wl .bk2,.wl .mr,.wl .gr,.wl .rs,.wl .mailc,.wl .frm,.wl .bud,.wl .tk2{background:var(--card)!important;color:var(--tx);border:0!important;box-shadow:var(--shadow)!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;border-radius:20px!important}
.wl .night:not(.pho) *{color:inherit}
.wl .pho .mu3,.wl .pho .mu2,.wl .pho small,.wl .pho .hc .t span,.wl .pho .ct,.wl .pho .lt{color:var(--photomu)!important}   /* the camera card stays dark in both themes: its grey is the dark grey */
.wl .night:not(.pho) .mu3,.wl .night:not(.pho) .mu2,.wl .night:not(.pho) small,.wl .night:not(.pho) .hc .t span,.wl .night:not(.pho) .ct,.wl .v1 .hero .foot{color:var(--mu)!important}
.wl .dcard .hc .t b,.wl .dcard .hc .r b{color:var(--tx)}
/* initials and avatars in one grey */
.wl .orb,.wl .ava,.wl .ava.av-v{background:var(--chip)!important;color:var(--mu)!important;box-shadow:none!important}
.wl .appr .st.now .ava{box-shadow:0 0 0 2px var(--tx)!important}
/* type: the web's sizes and weights */
.wl .big{font-size:32px;font-weight:600;letter-spacing:-.02em}
.wl .big .c,.wl .rev .big5 .c{font-size:19px;font-weight:500;color:var(--mu);letter-spacing:0}
.wl .rev .big5{font-size:36px;letter-spacing:-.02em}
.wl .lab,.wl .lab2{font-size:12px;letter-spacing:.06em}
.wl .hi b,.wl .k h4,.wl .sec h2,.wl .sec2 h2,.wl .lsth h2{font-weight:500}
.wl .sec h2,.wl .sec2 h2,.wl .lsth h2{font-size:15px;letter-spacing:0}
.wl .v1 .hero h3{max-width:none;font-weight:500}
.wl .v1 .hero h3 em{color:var(--mu)}
/* the company picker and round buttons, white like the web */
.wl .chip{background:var(--card)!important;color:var(--tx)!important;box-shadow:var(--sh1)!important}
.wl .chip svg{color:var(--tx)!important}
.wl .rb{background:var(--card);box-shadow:var(--sh1)}
.wl .rb .dot{background:var(--late)}
/* actions: cyan for the one main action, white with a line for the others */
.wl .act .p{background:var(--card);box-shadow:var(--sh1);height:52px;border-radius:999px}
.wl .act.main .p,.wl .btn.m,.wl .rounds .m span{background:var(--cy)!important;color:var(--inkc)!important;box-shadow:inset 0 1px 0 hsl(188 100% 86%),0 1px 2px hsl(190 80% 30% / .3),0 8px 20px hsl(190 80% 55% / .35)!important}
.wl .btn{height:48px;border-radius:999px;background:transparent;box-shadow:inset 0 0 0 1px var(--li2)}
.wl .btn.g{box-shadow:none}
/* bars and progress: thin, cyan for progress, red only for late */
.wl .bar .f,.wl .segbar .f{height:6px;border-radius:999px;background:linear-gradient(90deg,var(--cy2),var(--cy))!important;box-shadow:none!important}
.wl .bar .s,.wl .segbar i{height:6px;border-radius:999px;background:var(--chip)}
.wl .bar .s.r{background:var(--late)}.wl .bar .s.a{background:hsl(40 100% 50%)}
.wl .v1 .hero .bar{margin-top:20px!important}
.wl .ticks,.wl .ticks2{height:6px;gap:2px}
.wl .ticks .f,.wl .ticks2 .f{height:6px;border-radius:999px;background:var(--s2)!important}
.wl .ticks i,.wl .ticks2 i{height:6px;border-radius:999px;background:var(--chip)}
/* tiles carry no colour */
.wl .tile,.wl .tile2{background:var(--chip)!important;color:var(--mu)!important}
.wl .bk2{box-shadow:var(--shadow)!important}
/* states: a dot and a word, red only for late */
.wl .late{color:var(--late)}
.wl .wait{color:var(--mu)}
.wl .cardrow .r>.late::before,.wl .cardrow .r>.wait::before,.wl .k .ft .late::before,.wl .k .ft .wait::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:1px;background:var(--late)}
.wl .cardrow .r>.wait::before,.wl .k .ft .wait::before{background:hsl(40 100% 50%)}
.wl .dcard:not(.pho) .hc .lt{color:var(--late)!important}
.wl .dcard:not(.pho) .hc .lt.a,.wl .dcard:not(.pho) .hc .lt.g{color:var(--mu)!important}
.wl .dcard:not(.pho) .hc .lt::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:1px;background:var(--late)}
.wl .dcard:not(.pho) .hc .lt.a::before{background:hsl(40 100% 50%)}
.wl .dcard:not(.pho) .hc .lt.g::before{background:var(--ok)}
.wl .tag{background:var(--chip)!important;color:var(--mu)!important;box-shadow:none!important}
.wl .tag.c{background:var(--sel)!important;color:var(--seltx)!important}
.wl .tag.r{background:var(--latebg)!important;color:var(--late)!important}
.wl .tag.g{background:var(--okbg)!important;color:var(--ok)!important}
.wl .tag.a{background:var(--waitbg)!important;color:var(--waittx)!important}
.wl .after{background:var(--okbg);color:var(--ok)}
.wl .inv .stamp{border-color:hsl(40 100% 48%);color:var(--waittx);background:var(--waitbg)}
.wl .facts .w{background:var(--waitbg)!important;color:var(--waittx);box-shadow:none!important}
.wl .note2:not(.ok):not(.warn):not(.bad){background:var(--card);box-shadow:var(--shadow);border-radius:20px}
.wl .note2.ok{background:var(--okbg);color:var(--ok)}.wl .note2.warn{background:var(--waitbg);color:var(--waittx)}.wl .note2.bad{background:var(--latebg);color:var(--late)}
.wl .note2 b{color:inherit}
.wl .meter i{background:linear-gradient(90deg,var(--cy2),var(--cy))}.wl .meter i.ov{background:var(--late)}
/* charts of the approved screens use the web's one-hue data ramp */
.wl .sb i{background:var(--s4)!important}.wl .sb i:first-child{background:var(--s1)!important}.wl .sb i:nth-child(2){background:var(--s3)!important}
.wl .lg em{background:var(--s4)!important}.wl .lg span:first-child em{background:var(--s1)!important}.wl .lg span:nth-child(2) em{background:var(--s3)!important}
/* the menu: a white pill, a word under every icon, the open page on a grey pill */
.wl .nav{background:var(--card)!important;box-shadow:var(--sh3)!important;height:64px!important;padding:6px!important;gap:2px!important;border-radius:999px!important}
.wl .nav>div{width:78px!important;height:52px!important;border-radius:999px!important;display:flex!important;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:0!important;font-size:11px!important;font-weight:500;color:var(--mu)!important;background:transparent!important}
.wl .nav>div .i{width:18px!important;height:18px!important}
.wl .nav .on{background:var(--chip)!important;color:var(--tx)!important}
.wl .home{background:var(--tx)}
/* the invoice: an upright paper on a grey well, as the web shows a document; its marks are neutral */
.wl .dcard .inv{height:250px;border-radius:14px;background:var(--card2);box-shadow:inset 0 2px 2px hsl(220 40% 20% / .07);perspective:none}
.wl .inv .sh{transform:translateX(-50%)!important;top:14px;height:222px;width:200px;border-radius:8px;box-shadow:var(--sh3)!important;background:hsl(0 0% 100%);color:hsl(225 20% 8%)}
.wl .inv .sh .lg2 span{background:hsl(220 15% 71%)!important}
.wl .inv .sh i{background:hsl(220 14% 88%)!important}
`;
