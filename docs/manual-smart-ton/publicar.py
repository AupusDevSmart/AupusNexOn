# -*- coding: utf-8 -*-
"""Monta public/manual/smart-ton/index.html a partir de manual-publicado.template.html.
Embute as fontes Lexend e as figuras SVG. Na figura da placa V1 tira os rótulos ainda não
confirmados (ordem NA/C/NF dos relés e ordem dos pinos do X7).
Uso: python3 publicar.py   (depois: npm run build no AupusNexOn)"""
import base64, os, re

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.normpath(os.path.join(AQUI, '..', '..'))
FONTES = os.path.normpath(os.path.join(RAIZ, '..', 'aupus-nexon-api', 'tools', 'etiquetas-ton'))
DEST = os.path.join(RAIZ, 'public', 'manual', 'smart-ton', 'index.html')

def b64(p): return base64.b64encode(open(p, 'rb').read()).decode()

def svg(nome, tirar=()):
    s = open(os.path.join(AQUI, 'imagens', nome), encoding='utf-8').read()
    s = re.sub(r'<\?xml[^>]*\?>', '', s)
    s = re.sub(r'\s+xmlns:c2pa="[^"]*"', '', s)
    for padrao in tirar:
        s = re.sub(padrao, '', s)
    return s.strip()

# V1: rótulos dos 3 terminais de cada relé e dos pinos do X7 (posição y=87, x 222.5/239.5/256.5)
TIRAR_V1 = (
    r'<text[^>]*y="413"[^>]*>(?:NA|C|NF)</text>',
    r'<text x="(?:222\.5|239\.5|256\.5)" y="87"[^>]*>(?:AN1|GND|AN2)</text>',
)

html = open(os.path.join(AQUI, 'manual-publicado.template.html'), encoding='utf-8').read()
for k, f in (('LEX400', 'Lexend-400.ttf'), ('LEX500', 'Lexend-500.ttf'), ('LEX700', 'Lexend-700.ttf')):
    html = html.replace('{{%s}}' % k, b64(os.path.join(FONTES, f)))
html = html.replace('{{FIG_LINHAS}}', svg('fig-linhas.svg'))
html = html.replace('{{FIG_V1}}', svg('fig-placa-v1.svg', TIRAR_V1))
html = html.replace('{{FIG_V2}}', svg('fig-placa-v2.svg'))
assert '{{' not in html, 'placeholder sobrando'
os.makedirs(os.path.dirname(DEST), exist_ok=True)
open(DEST, 'w', encoding='utf-8').write(html)
print('ok', DEST, len(html) // 1024, 'KB')
