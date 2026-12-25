from pathlib import Path
import base64, json, html, zipfile
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / "brand"
NAVY, BLUE, GOLD, GREEN, CREAM = "#082137", "#1565AA", "#FFB511", "#2D6237", "#FBF2E6"
symbol = Image.open(B / "source/arara-master.png").convert("RGBA")
font_path = B / "fonts/Inter-ExtraBoldItalic.ttf"
font = ImageFont.truetype(str(font_path), 156)
regular = B / "fonts/InterVariable.ttf"
encoded = base64.b64encode((B / "source/arara-master.png").read_bytes()).decode()
tt = TTFont(font_path)
glyphs = tt.getGlyphSet()
cmap = tt.getBestCmap()
units = tt["head"].unitsPerEm

def text_paths(text, x, y, size, color):
    scale = size / units
    paths = []
    offset = 0
    for char in text:
        name = cmap[ord(char)]
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        paths.append(f'<path d="{pen.getCommands()}" transform="translate({x+offset*scale} {y}) scale({scale} {-scale})" fill="{color}"/>')
        offset += tt["hmtx"][name][0]
    return "".join(paths), offset*scale

def save_svg(name, width, height, body):
    (B / name).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {width} {height}" role="img" aria-label="TupiniRocket">{body}</svg>', encoding="utf-8")

def svg_symbol(x,y,size):
    return f'<image x="{x}" y="{y}" width="{size}" height="{size}" href="data:image/png;base64,{encoded}"/>'

def place(canvas, art, box):
    art = art.copy()
    art.thumbnail(box[2:], Image.Resampling.LANCZOS)
    canvas.alpha_composite(art, (box[0],box[1]))

for theme, ink in [("claro",NAVY),("escuro",CREAM)]:
    canvas = Image.new("RGBA",(1600,420))
    place(canvas,symbol,(15,10,400,400))
    d = ImageDraw.Draw(canvas)
    d.text((430,255),"Tupini",font=font,fill=ink,anchor="ls")
    advance = d.textlength("Tupini",font=font)
    d.text((430+advance,255),"Rocket",font=font,fill=GOLD,anchor="ls")
    canvas.save(B / f"logos/logo-horizontal-{theme}.png")
    a, w = text_paths("Tupini",430,255,156,ink)
    c, _ = text_paths("Rocket",430+w,255,156,GOLD)
    save_svg(f"logos/logo-horizontal-{theme}.svg",1600,420,svg_symbol(15,10,400)+a+c)

    stack = Image.new("RGBA",(1400,1050))
    place(stack,symbol,(370,0,660,660))
    sd = ImageDraw.Draw(stack)
    f = ImageFont.truetype(str(font_path),164)
    textwidth = sd.textlength("TupiniRocket",font=f)
    x=(1400-textwidth)/2
    sd.text((x,780),"Tupini",font=f,fill=ink,anchor="ls")
    sw=sd.textlength("Tupini",font=f)
    sd.text((x+sw,780),"Rocket",font=f,fill=GOLD,anchor="ls")
    tagline=ImageFont.truetype(str(regular),38)
    sd.text((700,870),"FROM DATA TO GROWTH",font=tagline,fill=ink,anchor="mm")
    stack.save(B / f"logos/logo-assinatura-{theme}.png")
    a,w=text_paths("Tupini",x,780,164,ink)
    c,_=text_paths("Rocket",x+w,780,164,GOLD)
    save_svg(f"logos/logo-vertical-{theme}.svg",1400,920,svg_symbol(370,0,660)+a+c)

    word = Image.new("RGBA",(1250,230))
    wd=ImageDraw.Draw(word)
    wd.text((30,170),"Tupini",font=font,fill=ink,anchor="ls")
    wd.text((30+advance,170),"Rocket",font=font,fill=GOLD,anchor="ls")
    word.save(B / f"logos/wordmark-{theme}.png")
    a,w=text_paths("Tupini",30,170,156,ink)
    c,_=text_paths("Rocket",30+w,170,156,GOLD)
    save_svg(f"logos/wordmark-{theme}.svg",1250,230,a+c)

symbol.save(B / "logos/simbolo.png")
save_svg("logos/simbolo.svg",1254,1254,svg_symbol(0,0,1254))
for size in [64,128,180,192,256,512,1024]:
    icon=Image.new("RGBA",(size,size),NAVY)
    place(icon,symbol,(int(size*.07),int(size*.07),int(size*.86),int(size*.86)))
    icon.save(B / f"icons/app-{size}.png")

# Small-size optical variant uses the brand initial for a readable browser tab.
for size in [16,32,48]:
    s=4
    icon=Image.new("RGBA",(size*s,size*s),NAVY)
    d=ImageDraw.Draw(icon)
    f=ImageFont.truetype(str(font_path),int(size*s*.79))
    d.text((size*s*.48,size*s*.47),"T",font=f,fill=GOLD,anchor="mm")
    icon.resize((size,size),Image.Resampling.LANCZOS).save(B / f"icons/favicon-{size}.png")
favicon=Image.open(B / "icons/favicon-48.png")
favicon.save(B / "icons/favicon.ico",sizes=[(16,16),(32,32),(48,48)])
a,_=text_paths("T",6,26,26,GOLD)
save_svg("icons/favicon.svg",32,32,f'<rect width="32" height="32" rx="6" fill="{NAVY}"/>'+a)

icons={
"analisar":'<path d="M4 20V12H8V20M10 20V7H14V20M16 20V3H20V20M3 21H21"/>',
"hipotetizar":'<path d="M9 18H15M9 21H15M9 16C9 12 5 12 5 8A7 7 0 0 1 19 8C19 12 15 12 15 16Z"/>',
"experimentar":'<path d="M9 3H15M10 3V9L4 19Q3 21 6 21H18Q21 21 20 19L14 9V3M7 15H17"/>',
"crescer":'<path d="M3 18L9 12L13 16L21 6M15 6H21V12"/>'
}
for name,body in icons.items():
    save_svg(f"icons/{name}.svg",24,24,f'<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{body}</g>')

colors={"navy":NAVY,"blue":BLUE,"gold":GOLD,"green":GREEN,"cream":CREAM,"white":"#FFFFFF","muted":"#516273","border":"#D7DEE3"}
tokens={"brand":colors,"semantic":{"background":CREAM,"surface":"#FFFFFF","text":NAVY,"textMuted":"#516273","primary":BLUE,"onPrimary":"#FFFFFF","accent":GOLD,"onAccent":NAVY,"success":GREEN,"onSuccess":"#FFFFFF","border":"#D7DEE3"},"fontFamily":"Inter, system-ui, sans-serif"}
(B / "tokens/brand.tokens.json").write_text(json.dumps(tokens,indent=2),encoding="utf-8")
css="""@font-face {
  font-family: Inter;
  src: url('../fonts/InterVariable.woff2') format('woff2');
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
}
:root {
"""
css+="".join(f"  --tr-{name}: {value};\n" for name,value in colors.items())
css+="""  --tr-font: Inter, system-ui, sans-serif;
  --tr-background: var(--tr-cream);
  --tr-surface: var(--tr-white);
  --tr-text: var(--tr-navy);
  --tr-primary: var(--tr-blue);
  --tr-on-primary: var(--tr-white);
  --tr-accent: var(--tr-gold);
  --tr-on-accent: var(--tr-navy);
  --tr-radius: 12px;
}
"""
(B / "tokens/brand.css").write_text(css,encoding="utf-8")

def luminance(hexcolor):
    rgb=[int(hexcolor[i:i+2],16)/255 for i in (1,3,5)]
    linear=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
    return sum(v*k for v,k in zip(linear,[.2126,.7152,.0722]))
pairs=[("Marinho / creme",NAVY,CREAM),("Branco / azul","#FFFFFF",BLUE),("Marinho / dourado",NAVY,GOLD),("Branco / verde","#FFFFFF",GREEN),("Texto secundário / creme","#516273",CREAM)]
contrast=[]
for name,a,b in pairs:
    la,lb=sorted([luminance(a),luminance(b)])
    ratio=(lb+.05)/(la+.05)
    assert ratio >= 4.5
    contrast.append(f"| {name} | {ratio:.2f}".replace(".",",")+" |")

guide="""# TupiniRocket — Guia de marca
Versão 1.0 • 17 de novembro de 2026

## Conceito
Arara-canindé em ascensão, com asas azuis, peito dourado e rastro de propulsão. A identidade liga brasilidade, análise de dados, experimentação e crescimento. Nome oficial **TupiniRocket**. Assinatura **FROM DATA TO GROWTH**.

## Origem e decisões desta versão
A prancha enviada por Bruno orientou a composição, as cores e a tipografia. O símbolo isolado foi recriado com IA e apresenta diferenças de desenho em relação à referência. Este arquivo mestre deve ser reutilizado em todas as aplicações. Os códigos hexadecimais abaixo são a padronização proposta para os tons da referência. O logotipo foi composto em Inter ExtraBold Italic. A tipografia da interface é Inter.

Os SVGs das logos que contêm a arara incorporam uma imagem PNG. As letras estão convertidas em curvas. A resolução nativa do símbolo é 1254 × 1254 px. Os wordmarks, o favicon em SVG e os quatro ícones de pilares são vetoriais. Para impressão de grande formato, será necessário vetorizar profissionalmente a arara.

## Paleta
| Cor | HEX | Aplicação |
| --- | --- | --- |
| Marinho | #082137 | Texto principal, fundos escuros, estrutura |
| Azul | #1565AA | Ações primárias, links, dados |
| Dourado | #FFB511 | Destaques e ações de ênfase com texto marinho |
| Verde | #2D6237 | Sucesso, crescimento, ícones de pilares |
| Creme | #FBF2E6 | Fundo claro, superfícies editoriais |
| Branco | #FFFFFF | Cards, texto sobre azul e verde |
| Texto secundário | #516273 | Descrições e metadados |
| Borda | #D7DEE3 | Divisores e contornos decorativos |

## Logos
- Horizontal claro, para cabeçalhos claros. Largura mínima recomendada de 220 px.
- Horizontal escuro, para fundos marinho. Largura mínima recomendada de 220 px.
- Assinatura vertical em PNG, para capas e apresentações. Largura mínima de 400 px para preservar a leitura da assinatura.
- Vertical em SVG, composição com símbolo e nome. A assinatura está disponível na versão PNG.
- Wordmark, para espaços horizontais compactos. Largura mínima de 140 px.
- Símbolo, para avatares e identificação visual. Tamanho mínimo de 64 px.
- App, quadrado marinho com arara. Exportações de 64 a 1024 px.
- Favicon, inicial T dourada sobre marinho. Variante óptica escolhida para leitura entre 16 e 48 px.

Os nomes claro e escuro indicam o fundo de destino. Os PNGs de logos têm fundo transparente. Reserve ao redor da área visível uma margem mínima igual à metade da altura da letra T. Preserve proporções, orientação, cores e posicionamento. Use os arquivos fornecidos para inserir a marca. Em fotografias, aplique a logo sobre uma área lisa creme ou marinho com o respiro indicado. Mantenha esse respiro dentro de avatares e recortes.

## Tipografia
Inter Regular 400 em textos, Medium 500 em controles, SemiBold 600 em subtítulos e Bold 700 em títulos. Corpo padrão de 16 px com entrelinha 1,5. Legendas a partir de 12 px. O peso ExtraBold Italic 800 é reservado à assinatura visual do nome.
A fonte e a licença SIL Open Font License estão em fonts/. Os arquivos CSS usam a fonte local.

## Ícones
Pilares Analisar, Hipotetizar, Experimentar e Crescer. Grid de 24 px, traço de 1,8 px e terminais arredondados. Os SVGs usam currentColor. Para herdar a cor do CSS, use inline SVG ou um componente que preserve currentColor. Ao usar img, aplique a cor por máscara CSS ou utilize o preto padrão do arquivo.
Ícones funcionais devem ter rótulos acessíveis. Use aria-hidden quando houver texto equivalente junto ao ícone.

## Contraste calculado
Pares destinados a textos de interface, com relação de contraste mínima de 4,5.
| Combinação | Relação |
| --- | --- |
"""+ "\n".join(contrast)+"""

Use marinho para texto sobre dourado. Use branco sobre azul ou verde. Indique estados com texto ou ícone além da cor. Para foco de teclado, use contorno azul com separação clara sobre fundos claros e contorno dourado sobre marinho.

## Integração
Importe tokens/brand.css preservando o caminho relativo para fonts/. Use tokens/brand.tokens.json em ferramentas que consomem JSON. Ao copiar para public/brand, mantenha a estrutura de pastas. Adote variáveis --tr-* nos componentes. O CSS fornece tokens e fonte, e a aplicação deve associá-los aos seus estilos.

Exemplo de marca no cabeçalho
```html
<img src="/brand/logos/logo-horizontal-claro.svg"
     alt="TupiniRocket" width="240" height="63">
<link rel="icon" href="/brand/icons/favicon.ico">
<link rel="apple-touch-icon" href="/brand/icons/app-180.png">
```

## Manutenção
A fonte única dos arquivos visuais é brand/. Preserve os nomes dos assets usados pela aplicação. Mudanças de identidade devem atualizar o guia, os tokens e a prévia na mesma entrega. O script source/build_kit.py recompõe as exportações a partir do mestre e das fontes com Python, Pillow, fontTools e Brotli.

Antes de concluir uma tela, revise proporção da logo, escolha da versão, respiro, tokens de cor, legibilidade, navegação por teclado e consistência dos ícones.
"""
(B / "README.md").write_text(guide,encoding="utf-8")
agents_instructions = """# TupiniRocket
Este projeto desenvolve a plataforma TupiniRocket.

## Identidade visual durante o desenvolvimento
Antes de criar ou alterar interfaces, materiais ou componentes visuais, leia brand/README.md e consulte brand/index.html.
Reutilize as logos e os ícones de brand/logos e brand/icons.
Use brand/tokens/brand.css ou brand/tokens/brand.tokens.json como fonte de cores.
Use Inter, disponibilizada em brand/fonts com sua licença.
Escolha a logo claro sobre fundos claros e a logo escuro sobre fundos marinho.
Preserve a proporção e o respiro especificados no guia.
A arara mestre é brand/source/arara-master.png. Reutilize esse desenho nas aplicações.
A grafia da marca é TupiniRocket.
Ao mudar a identidade, atualize assets, tokens, guia e prévia em conjunto.
Verifique contraste, leitura em tamanhos pequenos e acessibilidade dos componentes antes de concluir.
"""
if not (ROOT / "AGENTS.md").exists():
    (ROOT / "AGENTS.md").write_text(agents_instructions, encoding="utf-8")

cards = "".join(f'<div class="swatch"><div style="background:{value}"></div><b>{name}</b><code>{value}</code></div>' for name,value in list(colors.items())[:5])
pillars = "".join(f'<div class="pillar">{(B / f"icons/{name}.svg").read_text()}<b>{label}</b></div>' for name,label in zip(icons,["Analisar","Hipotetizar","Experimentar","Crescer"]))
page="""<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TupiniRocket · Kit de marca</title><link rel="stylesheet" href="tokens/brand.css"><style>
*{box-sizing:border-box}body{margin:0;background:var(--tr-cream);color:var(--tr-navy);font-family:var(--tr-font)}main{max-width:1160px;margin:auto;padding:56px 32px}header{border-bottom:1px solid var(--tr-border);padding-bottom:24px;display:flex;justify-content:space-between;align-items:center}h1{font-size:18px}p{line-height:1.6;color:var(--tr-muted)}.hero{display:block;width:min(760px,100%);margin:20px auto}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}.tile{background:white;border-radius:18px;padding:24px}.dark{background:var(--tr-navy)}.tile img{width:100%;display:block}h2{margin-top:56px;font-size:28px}.palette{display:flex;gap:16px}.swatch{flex:1}.swatch div{height:100px;border-radius:12px;margin-bottom:12px}.swatch b,.swatch code{display:block;margin:6px 0}.pillars{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}.pillar{padding:24px;background:white;border-radius:12px;display:flex;flex-direction:column;gap:16px}.pillar svg{width:32px;height:32px;color:var(--tr-green)}a{color:var(--tr-blue)}.app{display:flex;align-items:center;gap:24px}.app img{border-radius:20px}.type{font-size:48px;font-weight:700;letter-spacing:-1px}.button{display:inline-block;background:var(--tr-blue);color:white;padding:12px 20px;border-radius:12px;text-decoration:none}.note{max-width:850px}footer{margin-top:48px;border-top:1px solid var(--tr-border);padding-top:20px}@media(max-width:650px){.grid{grid-template-columns:1fr}.palette{flex-wrap:wrap}.swatch{min-width:100px}.pillars{grid-template-columns:1fr 1fr}.type{font-size:32px}}
</style><main><header><h1>TupiniRocket · Kit de marca</h1><span>Versão 1.0 · Novembro 2026</span></header>
<img class="hero" src="logos/logo-assinatura-claro.png" alt="TupiniRocket — From data to growth">
<div class="grid"><div class="tile"><img src="logos/logo-horizontal-claro.svg" alt="Logo sobre fundo claro"></div><div class="tile dark"><img src="logos/logo-horizontal-escuro.svg" alt="Logo sobre fundo escuro"></div></div>
<h2>Paleta da marca</h2><div class="palette">"""+cards+"""</div>
<h2>Ícones de aplicativo</h2><div class="app"><img src="icons/app-192.png" width="128" height="128" alt="Arara"><img src="icons/favicon.svg" width="48" height="48" alt="Favicon T"><p>Arara para avatares e aplicativos.<br>Inicial T para abas de navegador.</p></div>
<h2>Tipografia</h2><div class="type">Inter · Dados em crescimento.</div><p>Textos claros, hierarquia consistente e leitura confortável.</p>
<h2>Pilares</h2><div class="pillars">"""+pillars+"""</div>
<h2>Aplicação no produto</h2><div class="tile"><h3>Transforme dados em experimentos</h3><p>Organize hipóteses e acompanhe os aprendizados do seu produto.</p><span class="button">Criar experimento</span></div>
<footer><p class="note">O símbolo foi recriado a partir da referência. Os SVGs com arara incorporam PNG. Wordmarks e ícones de pilares são vetoriais. A paleta e a variante T para favicon foram padronizadas nesta versão.</p><a href="README.md">Consultar guia de uso</a></footer></main></html>"""
(B / "index.html").write_text(page,encoding="utf-8")
# Portable visual overview composed from the same exported assets.
board=Image.new("RGB",(1600,1700),CREAM)
draw=ImageDraw.Draw(board)
def label(x,y,text,size=32,color=NAVY):
    draw.text((x,y),text,font=ImageFont.truetype(str(regular),size),fill=color)
label(70,45,"TupiniRocket / Kit de marca",28)
label(1230,45,"Versão 1.0",24)
hero=Image.open(B / "logos/logo-assinatura-claro.png")
hero.thumbnail((1120,840),Image.Resampling.LANCZOS)
board.paste(hero,((1600-hero.width)//2,100),hero)
for x,theme,color in [(70,"claro","#FFFFFF"),(825,"escuro",NAVY)]:
    draw.rounded_rectangle((x,920,x+705,1105),radius=24,fill=color)
    logo=Image.open(B / f"logos/logo-horizontal-{theme}.png")
    logo.thumbnail((675,178),Image.Resampling.LANCZOS)
    board.paste(logo,(x+15,924),logo)
label(70,1160,"Cores da marca",36)
for i,(name,color) in enumerate(list(colors.items())[:5]):
    x=70+i*300
    draw.rounded_rectangle((x,1225,x+270,1335),radius=18,fill=color,outline="#D7DEE3")
    label(x,1350,name.capitalize(),24)
    label(x,1390,color,26)
label(70,1490,"Inter",58)
label(70,1580,"FROM DATA TO GROWTH",25)
label(650,1500,"Analisar  ·  Hipotetizar",30)
label(650,1560,"Experimentar  ·  Crescer",30)
board.save(B / "kit-preview.png")
with zipfile.ZipFile(ROOT / "TupiniRocket_Kit_de_Marca.zip","w",zipfile.ZIP_DEFLATED) as archive:
    for path in sorted(B.rglob("*")):
        if path.is_file():
            archive.write(path,path.relative_to(ROOT))
    archive.write(ROOT / "AGENTS.md","AGENTS.md")
print("Kit gerado.", len(list(B.rglob("*"))), "entradas.")
print("\n".join(contrast))
