"""Eleven original classic-width skins. Run with Python + Pillow.
Each glyph is a hand-placed pixel. Capitals also build the raised shell.
Front strips: sleeve / chest / sleeve (optional), then trouser legs.
"""
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / 'public' / 'skins'
COMMON = '171329 fff3df faffff cf826c f4b28c ffd4a3 f38a82 bb662e f7ad37 ffe287'
PARTS = [(0,0,32,0,8,8,8), (16,16,16,32,8,12,4),
         (40,16,40,32,4,12,4), (32,48,48,48,4,12,4),
         (0,16,0,32,4,12,4), (16,48,0,48,4,12,4)]

def rect(i, side, layer):
    u,v,U,V,w,h,d = PARTS[i]
    if layer: u,v = U,V
    return [(u+d,v+d,w,h), (u,v+d,d,h), (u+d+w,v+d,d,h),
            (u+2*d+w,v+d,w,h), (u+d,v,w,d), (u+d+w,v,w,d)][side]

def mirror(rows):
    return [row[::-1] for row in rows]

def rows(s, w, h):
    r = s.split()
    assert len(r)==h and all(len(x)==w for x in r), (w,h,r)
    return r

def skin(n, name, colors, face, profile, hair, crown, suit, back, sleeve, legs, boots,
         *, skin_tone='', eyes=(4,5), left_profile='', badge='', sole=''):
    palette = dict(zip('0123456789abcdefghijklmnop', (COMMON+' '+colors).split(), strict=True))
    if skin_tone: palette.update(zip('3456', skin_tone.split(), strict=True))
    im = Image.new('RGBA',(64,64))
    # Use a darker foundation under raised trim. A little broken light
    # groups flat fields into short strands, folds and bevels.
    def paint(i,side,art):
        x,y,w,h = rect(i,side,0)
        X,Y,_,_ = rect(i,side,1)
        assert len(art)==h and all(len(row)==w for row in art), (name,i,side,art)
        for j,row in enumerate(art):
            for k,c in enumerate(row):
                rgb = bytes.fromhex(palette[c.lower()])
                raised = c.isupper() and side!=5 and not (
                    (i==1 and side in (1,2,4)) or (i in (2,4) and side==2) or
                    (i in (3,5) and side==1) or (i>=2 and side==4))
                if i==0 and side==0 and j in eyes and k in (1,2,5,6):
                    assert not raised, (name,'eye',j,k)
                seed = ((k//2)*7+j*13+side*17+n*3+i*11)%11
                light = (0,-5,-3,-6,6,-16)[side] + (seed%5-2)*2
                if i and side<4 and k==0: light -= 6
                if i and not j: light -= 7
                def tint(delta):
                    return tuple(max(0,min(255,a+delta)) for a in rgb)+(255,)
                im.putpixel((x+k,y+j),tint(light-(19 if raised else 0)))
                if raised: im.putpixel((X+k,Y+j),tint(light+3))
    F,P,B,T = [rows(s,8,8) for s in (face,profile,hair,crown)]
    other = rows(left_profile,8,8) if left_profile else mirror(P)
    for s,a in enumerate([F,P,other,B,T,[B[-1],B[-1]]+[P[-1][j]*2+F[-1][2:6]+other[-1][7-j]*2 for j in range(2,8)]]):
        paint(0,s,a)
    body = rows(back,8,12)
    front,arm1,arm2 = [],[],[]
    for row in suit.split():
        assert len(row) in (12,16), (name,row)
        arm1.append(row[:4]); front.append(row[4:12]); arm2.append(row[12:] or row[:4][::-1])
    pant1,pant2 = [],[]
    for row in legs.split():
        assert len(row) in (4,8), (name,row)
        pant1.append(row[:4]); pant2.append(row[4:] or row[::-1])
    def join(a,b): return [l[-1]*2+r[0]*2 for l,r in zip(a,b)]
    def caps(i,f,b):
        paint(i,4,[b[0],b[0],f[0],f[0]])
        paint(i,5,[b[-1],b[-1],f[-1],f[-1]] if i<4 or not sole else rows(sole,4,4))
    for s,a in enumerate([front,join(body,front),join(front,body),body]): paint(1,s,a)
    caps(1,front,body)
    for i,f,side in [(2,arm1,sleeve),(3,arm2,badge or sleeve),(4,pant1,boots),(5,pant2,boots)]:
        outside=rows(side,4,12)
        # Outside strips read from the back towards the front.
        odd=i%2
        if odd: outside=mirror(outside)
        rear=[]
        for j,(line,edge) in enumerate(zip(f,outside)):
            if odd: line,edge=line[::-1],edge[::-1]
            r = line[-1]+edge[1]+edge[1]+edge[0]
            if i>=4 and j<4: r=mirror([line])[0]
            rear.append(r[::-1] if odd else r)
        for s,a in enumerate([f,join(rear,f) if odd else outside,outside if odd else join(f,rear),rear]):
            paint(i,s,a)
        caps(i,f,rear)
    # Check every pixel of the exported model, including unused atlas gaps.
    used=set()
    for i in range(6):
        for layer in (0,1):
            for side in range(6):
                x,y,w,h=rect(i,side,layer)
                for u in range(x,x+w):
                    for v in range(y,y+h):
                        assert (u,v) not in used
                        used.add((u,v))
                        assert im.getpixel((u,v))[3] in ((0,255) if layer else (255,))
    assert len(used)==3264
    assert not any(im.getpixel((x,y))[3] for y in range(64) for x in range(64) if (x,y) not in used)
    OUT.mkdir(exist_ok=True)
    path=OUT/f'{n:02}.png'
    im.save(path,optimize=True)
    with Image.open(path) as check:
        assert check.mode=='RGBA' and check.size==(64,64) and check.tobytes()==im.tobytes()
    print(path.name,name,len(im.getcolors(4096)))

# 01 杏雨 — twin ginger plaits, brass frog fastenings, apricot blossom
skin(1,'杏雨','532337 95313b c95137 f57c42 ffad58 12373e 146057 20907a 52c79a aff4bd 842447 cc3450 fe6371 ffa696 ffddad fff7ca',
'''bCddcCbb CDedDCcL DdDCbCLN Ccb354bM C005500b B1g55g1B C655556C b455554b''',
'''abbccCdb bcddDEdc bcdCddcC acCbcbcb abCb343b bbCb453b abBb3Icc aaBcba8b''',
'''abbccbbc bCcdedCb bDddcdDc bCcbcbCb aBcbcbBa aBbcbaba fGiGGiGf aCBaaBCa''',
'''abbccbbc bccddccb bcdccddb bcdccedc cddcddcc cedeccdc cddecddM bcdccdMN''',
'''HIIgCDg33gDC
IjjhBCIgGICB
hihiChI8IihC
ghihBggIHggB
ghgh89HHGg98
gihgCdI8IhdC
GHigbcghigcb
IJIhfghhgghf
PpPPKKL88LKK
HhHhLMM99MML
3443gGIijIGg
4554ghHPPHhg''',
'''aCCaaCCa bDcggcDb aBHIJHBa gHhIIhHg ghh8ihhg ggiPPigg fghiiihf ffghhggf kkLMMLkk lLMMNMLl gLKhhKLg LLgPPgLL''',
'''gHII HIJJ ghih ggig gghg gMhg M9Mi gMhi PPPP ihhh 3443 4554''',
'''ghhi ghij gHII PPpp 3445 4555 4554 fggf GHIG g8If ghhg affa''',
'''gghi ghhi gHHI ppPP 3344 4455 3444 fggg GHIH gh8g fghg afff''')

# 02 潮汐 — dark skin, frosted curls, asymmetric headphones, wave jacket
skin(2,'潮汐','18203a 283459 41507e 7581b5 2340a1 2168df 289fff 38dfed b3fff9 773847 cb593d ff8140 ffc650 839fc5 c6e3f1 efffff',
'''nopOPPon OPPOopPO PoNPopNn Nab3N33N H003300H H2h44h2H a645546a b344334b''',
'''noOPnoOP OPOnOPPo noNabNon nabaabaN abGHHGaa bbHIIH3a abGHHG3b aaabba3b''',
'''noOPPOnn OPPonPOo onNONnon nnbbbnnn bbbccbbb abbcbbba aabbbbaa aaabbbba''',
'''nnooPpon oPpponoP pPOnoppO pOnnOPoo npoPPonP onOPoopP poOnoPPo npoPPpon''',
'''FggflLjbbaKL
fghfKLLaabKG
FhhgGLLaaiGF
IIHHgGaHigfe
hgfffgHiigfe
gfeeefhhgGff
eefbeggFFGhh
bbbcfFggggff
GHHGbcFFFFcb
abbbabbbccba
3344aHLmmLHa
3444aaabbbaa''',
'''gKLmmLKg fGKLlKGf efGKKGfe eeffffee efgHHife fgHIIHgf GHIhffgi IIHggHII HhgHHHHh abccbbba aHLLLLHa aaaabbaa''',
'''gFFg gggh fghh IIII hggg gfff feee abbb GHHH bbbc 3344 4443''',
'''bcbbabcb cdcbabbc BHHbbabc bggbaabb bccbabbc abbaabcb aabbbaab abbaaLLb GHHGIHHG eefggffe pPIIiiPp bccbbccb''',
'''bbbc bccd BHHH bggf bbbc abbb aabb abba GHHI feef ppPI abcc''',skin_tone='7d3d39 a95941 d88153 d56152',badge='''KGff Lggg KLgg KLff KLea KKbb bbba abbb GHHG bbbc 3344 4443''')

# 03 赤栎 — red panda in a leaf clasp cloak
skin(3,'赤栎','291c2c 503039 893538 c84b2f ef702f ff9e43 ffc871 d9af88 fff0ce 273c36 3f6736 72a339 b2cd45 e1f57d 953241 d54741',
'''ABdEEdBA BIdFFdIB DEfggfED IIFeeFII I00ii00I h20ii02h dhiaaihd cdhIIhdc''',
'''ddeeecBA eefefdBI dedeeeDC cdddeedE ccddeefI ccdddeeh bccddddd bbccddcc''',
'''dddeeddd deeffeed dfeeeefd deeddeed cddccddc ccddddcc bccddccb bbccccbb''',
'''dddeeddd eeefffee feeeffef deffeefd ddeeefdd ceeffeec AAdFFdAA ABdEEdBA''',
'''KLLkKLLMMLLK
LMMlLMMNNMML
MLLkKLL98LLK
lkjjjKK88Kkj
kjbadjLkLjdd
jbcddde21eed
cdeeddfIIffd
cdeecdfIIedc
bcddabab88ba
BAAAbba788ab
abaaCddeedDC
aabaKCCDDCCK''',
'''KLLMMLLK LMMNNMML kLLmmLLk jkLllLkj jkklkkkj jkkLlkjj jkLMMLkj jLMNNMLj jlk8kkLj kkk8lkkk kjjkkkjk jjjjjjjj''',
'''KLLL LMMM MLlk lkkj kjbb jbcd cdde cdee bccd BAAA aaba baaa''',
'''kKdc kjcc jbbc acdd acce bbbc aaab bbaa BCCB aba0 abba 0000''',
'''kkkd kjjc jbbc accd accd bbbb aaab bbaa BCCB aaba abba 0000''')

# 04 星芒 — EVA helmet with a reflected orange planet
skin(4,'星芒','161932 283355 415680 778eb2 b4d3df e3f3f5 ffffff 63264f b13d48 f0652c ffa633 ffe675 18778a 35ddda b0fff5 84498c',
'''DEfGGfED EFDBBBDE FBaPPaaF EalpphiE DaikjkiD BaiikljB DBhjjhBD dEFCCFEd''',
'''eEfGGFee feGFFGff dEDCCCDe cDCBbbCd bCBNNBCb bCBNOBCb cDCBBCdc bcdEEedc''',
'''deFGGFed eFggggFe eefEEfee ddbbbbdd cCNNNNCc bbbccbbb cdeDDedc bcdccdcb''',
'''deFGGFed eeggffee fefffgff feDEEDef feDNNDef feDCCDef eeffffee dEFGGFEd''',
'''EFFeCBbbbbBC
FGGfEJDDDDJE
EdeeFJFGGFJF
JJJJfJBBBBJf
KKKkeJCNNcJe
cefebJCMMcJb
defedJBBBBJd
cdeecJEEEEJc
BCBbbccaaacb
NCCnDBCNNcBD
abbadBBBBBBd
bcbbedeeeede''',
'''cDEEEEDc cFJJJJFc cFkkjkFc cFEEDEFc bDccccDb bCBNNBCb bCBNNBCb bDccccDb cFEEDEFc cEJkkJEc bCBBBBcb abbbbbba''',
'''DFFF FGGG eeee JJJJ KKkk cdef dfee cdee BCBB NCCN abba bccb''',
'''deef cdef cdee bCCc eFFe dEEd cbbd JJJK cbbc DEFf CDEe abba''',
'''deee cdef cdee bCCC eFFe dEEd cbbc JJJJ bbbc DEEf CDEe abbb''',eyes=(3,4,5),badge='''DFFF FGGG eeee JJJJ KKKK cdde BNOB BMMB BCBB NCCN abba bccb''')

# 05 霜誓 — silver tournament armour, winged sapphire, split tabard
skin(5,'霜誓','1d1a34 30324f 4e5a7d 7d92b2 b6d6df eefcff 162652 204395 267be1 36c2ff 9bf4ff 8f4327 c97729 f3ae3f ffe68c 933155',
'''bcDNNDcb cDEOOEDc DEONJNOE ENcNNcNE Na0cc0aN aijccjia BCdEEdCB bBCEECBb''',
'''bccdeDDc cdeeffED deefeedE NNNNMMNN ccMNNMbb bcLLMLaa bbcMcdDB abbccDCb''',
'''bcDDDDcb cdEFFEdc deEFFEed MNNNNNNM bccddccb bbbccbbb bcdDDdcb abccccba''',
'''bccDDccb cddeeddc ddeeceed deeNNeed deFNNFee eefNNfee deENNEed cdDNNDdc''',
'''DEFEHIGbbGIH
EFEDIGMddMGI
NNNNHMNNNNMH
CDdcNDeOOeDN
bcbcdENKJNed
cdcbcdNJJNdc
babcbdENNEdb
MNNmbbcddcbb
dEEdlMMOOMMl
cDDcbgMNNMgb
bcbbiihNNhii
abaabhiNMiha''',
'''HIIGGIIH IIHGGHII IHhMMhHI HhMNNMhH hhNOONhh ghhNNhhg gghNNhgg ghgNNghg hhgNNghh hihMMhih hijhhjih ihmhhmhi''',
'''DEFE EFFE NNNN cDdc bcbc cdcc abbc MNNM dEEd cDDc bccb abba''',
'''cdhN bciN bbhM ccig DEEd cdDc MNNM bccb cDDd bccc DEEe abba''',
'''cccd bcdc bbcc cccc DEEE cDDc MNNM bccb cDDd bcdd DEEE abbb''')

# 06 蜜芯 — honey-powered delivery automaton, striped knuckles
skin(6,'蜜芯','15162a 27273e 44445c 68677c 953d21 cc5918 f89212 ffc42a ffe672 ffffbe 156967 19b988 63ffd1 c4ffff b14448 f67c50',
'''fgHIHHgf gIJJIIHg hHCCCCGh GCaaaaCG HanaanaH HamaamaH GCkaakCG eFGHHGFe''',
'''fgHHHHgf ghiiihhg hhGGHGgg gFBCBBfg fBKLMBbg eBKMLBbg eFBCBBfg eefgghfe''',
'''fgHHHHgf gHIIIIHg hggggggh gGFFFFGg fFabbaFf fFabbaFf eFcMMcFe eFGHHGFe''',
'''fgHHHHgf gHIIIIHg gHhiiihg ghhccihg ghiMMihg ghiccihg ghiiiihg fgHIHHgf''',
'''GHHGbcddddcb
HIIHHGffffGH
hhggIHHHHHHI
fggfHhCbbChH
bccbgBkMMkBg
abcbfBmNNmBf
bccbeBkMMkBe
GHhgcbCbbCbc
HIihbccccccb
CGCGaBCCCCBa
bcdbbcHHHHcb
abbaaagffgaa''',
'''abccccba gGHIIHGg hIhhhhIh gHCCCCHg gHabbaHg gHCCCCHg gHabbaHg fGCCCCGf fGgLLgGf eFGHHGFe bccccccb aabbbbaa''',
'''GHHH HIII gggh cgcg bccb abcb bccb GHhg HIih CGCG bccc abba''',
'''bccc abba cdcb abba gHHg hIIh fgge bccd abba GHHg HIIh bccb''',
'''bccc abba cdcb abba gHHH hIII fggg bccc abba GHHH HIII bccc''',sole='bbbb bggb bggb bbbb')

# 07 紫苏 — midnight alchemist, crescent beret, lilac braid and vial
skin(7,'紫苏','1c1439 35225d 583891 8450bf a86ee9 d79eff fbd6ff 133749 18505f 348786 55cda3 c8ffb1 782750 ba336e fb6f9f ffb9be',
'''BCCcDCBa CDEdcBBA BbBAABON fFeefEPO E005500f D1o55o1E C655556D d45555cE''',
'''bcCDDEDC cdeEEEDc bcccBBbb AAAaaabb cdeefefE cdedfe3D bcDcd54C bcDcd3ad''',
'''bCcDDEDC cDDEEFEd bccdddcc AbBbbbBA dEfeFfed cdeFedec bCdEcdDc bCcdCedc''',
'''bCcDDEDC cdDeeeed cDEfffED bDEfeeed bcddeedc bccdcedc bbcddcON BCCcDCPN''',
'''dEEcDaG44Gce
CCDbEbaGGadF
bbcbdcbaacEd
abaaccb89bFC
bdbacbaLOaCE
acaabbBkkBa8
abcaabABBAEd
BCCD88bbb89F
DFFdeM8888cd
CCCbbMkKL8bb
3443cBaKLbBc
4554dCabbacD''',
'''dEcbbCeD cDFEefDc bcDFFDCb abbCCbba bba88abb cbaOOabc cbaNPabc dbbMMbbd cbcaacbc cDbbbbDc dDcaacDd eDcbbcDe''',
'''cDEE bCCD abbc aaba bacb abca abbc BCCD DFFd CCCb 3444 4554''',
'''dCCb eDCc GFEd bcca abba cbbc abba cDdc bCcb a8ba bcca 0aa0''',
'''dCCc eDcc GFEd bbcc abba cbbb abba cDdd bCcc ab8b bccc 0aaa''',left_profile='''aBCdeeCb CDDEeEDc ONbaabcc PONbcdaa N8eefdec E3fdeCdb D453dCcb Ecdcdcbb''')

# 08 荷包 — frog rain hood, lotus satchel and polka-dot wellies
skin(8,'荷包','133747 166057 32965b 6ec84f ade859 e8ff99 572e37 8d4934 b96936 df8e45 f5af45 ffd55d fff08b fd7991 da4060 fff7d1',
'''DEeddeED E02DD20E DdDEEDdD CghjjhgC B005500B D1a55a1D E655556E bEFffFEb''',
'''ccdddeED cdeeeedf cdededdd bccddedc bbccdddb bccndndd bccdeeee bbccdddb''',
'''ccddddcc cddeeedc deefeeed ccddddcc bccddccb bcnccncb bccddccb bbccccbb''',
'''ccddddcc cddeeedc deefeeed ceeeefed ddddeeed ddeeeddc dEEddEEd DEeddeED''',
'''LLKkCDEbbEDH
LMMLDBCCCCHE
klmleeFFFHfe
lllkLbbLHbbL
lmlklffHijfl
klkkklHljllk
kllklHllallk
jlkkHllllllk
CDEcHOOOoklk
FFEDONPNOLLL
3443ONNNOmmm
4554hOOOhjjh''',
'''cDEFFEDc bCDEEDCb bbcDDcbb kHbbbblk klHllllk kllHllmk kmllHllk kllllHlk klmlllHk LLLLLLLH MMMMMMMH hkkkkkkh''',
'''kLLL lmmL kllm kllk klml klkl kllk jkll CDEE FFED 3344 4554''',
'''bcca bbca 3444 4555 4554 EFFE cDDc cdec cncc bccc DDEd abba''',
'''abbc abbc 3344 4455 3454 EFFF cDDD cddd cncd bccc DDEE abbb''')

# 09 砂隼 — desert aviator, copper goggles, trailing vermilion scarf
skin(9,'砂隼','251d30 432335 6f3841 9a5541 c17b4b e6ac6a ffda88 133949 156073 2898a2 68dccc cafeef 8f1b35 ce2e32 ff6330 ffa151',
'''bCDdeDCb EFFddFFE FkJFFJkF cDEabEDc b003300b a1i44i1a b455554b MNN44NMM''',
'''bcddeedc cdeffedE EEEeeeeF dCcccdcD cbEFDabb baDcC34a babba34b aaaabMMM''',
'''bccddccb cdefffed EEEEEEEE cdccdddc bcbbbbcb abbcbbba babbbaba mMMNNMMm''',
'''bccddccb cdeffedc cdefeedc cdeffedc cdeffedc bcdffedb cCDdeDCc EFFddFFE''',
'''dEEcNNOOOONM
eFfeMNNNNOON
ddfdEMNMMNME
bccbDEcggcEd
cdccbDEffcbb
bccbbdDEegbb
aababcgDEgbb
bcdbdegbDEed
EFFEaccc8DEa
DEEDcde8acdc
abbbdeeffeed
baabcdbhhbdc''',
'''MNOOOONM mMNNNNMm cMNMbeec dNOMdebd cONMcbdc bNMMbddb cNMbbbdc NMbddbbb NOcbaaca MOMabddb mcdbbccc bccbbccb''',
'''dEEE eFFf ddfd bccb cKic bIhc abba bcdb EFFE DEED abbb baab''',
'''hicbhiih hijhijjh hiihiiih hhiibbab hiihcccb hhbbihhh EEFeeffE dcbcbbcd cccb bcca acba abba''',
'''hhii hiij hiih bbab cccb hhhi EEEF dddc cbbc bbcc accb abbb''',skin_tone='a25337 cb7142 f29f5c e37041')

# 10 听雪 — snow leopard, patterned wool scarf and mitten pads
skin(10,'听雪','201b37 434569 7379a0 a1aed0 c8d8eb f5fcff 5e1639 9e2046 cd3350 f95857 ff965e ffc085 195570 208197 49bec2 91eeea',
'''ABeffeBA B6dccd6B edeffede dfceecfd f00ff00f f2mbbm2f dff66ffd effaaffe''',
'''edffeeBA effcfdB6 dcfeeedd effdeeff fdefcfff ceefffde eefdcffe ddeeefee''',
'''eeeffeee ecdefdce fefddfef efceecfe ceeffeec defccfed edfeefde ddeeeedd''',
'''eeeffeee ecdefdce fefddfef efceecfe ceeffeec defccfed AAdffdAA ABeffeBA''',
'''OOPnHIIJJIIH
PPOoIJJKKJJI
NOnmKLIHHILK
mnomJJIILIjj
nnmnjIIHKIfn
PPPPfIIHKIef
OmmoeGHHGIdf
MNNMnmKLmImm
HIihmnjjmnmn
JKkJmnfFnmnm
effedeeffeed
dEEdcedeedec''',
'''HIIJJIIH IJJKKJJI HIJJJJIH mHHIIHHm nooffoon mmffffmm mfFppFfm mmpFFpmm nopffpon mnoffonm deeffeed cedeedec''',
'''nOOP PPPO NOnm mnom nnmn PPPP Ommo MNNM HIIi JKKJ efff dEEd''',
'''deef dfcf efed cefe eefc dfec OOPP mnom mnon mmnm fEEd abbc''',
'''deef fcef ffde cefe eefc dfec OOPP mnom mnon mmnm fEEd abbc''',sole='beeb e66e e66e beeb')

# 11 珊瑚 — reef princess, sea-glass diadem, pearl scales and floating fins
skin(11,'珊瑚','23204d 293475 245e94 288caa 42c5c6 90f3d9 e1ffe4 762355 a03063 d94468 fd7677 ffa089 ffd6aa 593684 8a53b2 c58fdb',
'''bDeCcdDb CDdEFEcC EcC99CdE Dc9459CD C005500C B1n55n1B D655556D E455554E''',
'''bcddeedb cdEEffec dEeddecE ceDcb9cD bcKJKK9C cdJLJ34B ed9cd54D deFcd3bE''',
'''bcdeedcb deefeefd cdeffedc bDcdecDb bCdeedCb cDceecDc dEdbbdEd eFdcbdFe''',
'''bcdeedcb cdEffeec dEfeefEd cecddeed bDccedCb cDEcceDc bEdeedEb bDeCcdDb''',
'''KLLjEcM44McE
LMMkFe9MM9eF
klljDec99ceD
3443CdJKLJdC
4554DeJLLJeD
4554eFhJJhFe
3443Eg8998gE
DEEDfbg99gbf
EFFEdcDffDcd
dEEdcdEddEdc
3443bcdeedcb
4554nOcddcOn''',
'''eFdcbdFe fGecceGf eDfeefDe dCeFFeCd cBdEEdBc bcdFFdcb cdeGGedc defPPfed efpOOpfe fpoNNopf ponbbnop onbccbno''',
'''jKLL kLMM jkll 3344 4455 4455 3344 DEEE EFFF dEEE 3344 4455''',
'''OPod pOnc Nodc bcdE cdeD deFc eFdc dEcc cDbb bNop nOpP oPff''',
'''OPpo pOon Nodd bccD ccde ddeF eFdc dEcc cDbb bNop nOpP oPff''')
