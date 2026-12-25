# TupiniRocket — Guia de marca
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
| Marinho / creme | 14,77 |
| Branco / azul | 6,05 |
| Marinho / dourado | 9,25 |
| Branco / verde | 7,21 |
| Texto secundário / creme | 5,66 |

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
