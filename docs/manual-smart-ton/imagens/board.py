# Gera as representações visuais (SVG) das placas Smart TON V1 e V2.
AZ="#161633"; SEC="#5A5B70"; LIN="#D5D7DE"; F2="#F1F2F6"; VE="#177A3C"; VC="#70C04B"; SM="#2F4DA0"
def esc(s): return s.replace("&","&amp;").replace("<","&lt;")
class S:
    def __init__(s): s.o=[]
    def r(s,x,y,w,h,fill="#fff",st=AZ,sw=1.2,rx=3,extra=""): s.o.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{st}" stroke-width="{sw}" {extra}/>')
    def t(s,x,y,txt,size=10,fill=AZ,w=400,anchor="start",mono=False,rot=None):
        ff=' font-family="JBM, monospace"' if mono else ''
        tr=f' transform="rotate({rot} {x} {y})"' if rot else ''
        s.o.append(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{w}" fill="{fill}" text-anchor="{anchor}"{ff}{tr}>{esc(txt)}</text>')
    def c(s,x,y,r,fill,st="none",sw=0): s.o.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{st}" stroke-width="{sw}"/>')
def borne(s,x,y,nome,pinos,pw=17,cor=SM,lab_above=True,numeros=None):
    """bloco de bornes horizontal; pinos = lista de rótulos (esq→dir)"""
    w=pw*len(pinos)
    s.r(x,y,w,20,fill="#fff",st=AZ,sw=1.2,rx=2)
    for i,p in enumerate(pinos):
        cx=x+pw*i+pw/2
        s.c(cx,y+10,5.2,cor)
        s.c(cx,y+10,2,"#fff")
        ly = y-5 if lab_above else y+32
        s.t(cx,ly if lab_above else y+31,p,size=6.6,fill=SEC,anchor="middle")
    s.t(x+w/2, (y-17) if lab_above else (y+44), nome, size=10, w=500, anchor="middle")
    return w
def borne_v(s,x,y,nome,pinos,ph=17,cor=SM,lado="dir"):
    h=ph*len(pinos)
    s.r(x,y,20,h,fill="#fff",st=AZ,sw=1.2,rx=2)
    for i,p in enumerate(pinos):
        cy=y+ph*i+ph/2
        s.c(x+10,cy,5.2,cor); s.c(x+10,cy,2,"#fff")
        if lado=="dir": s.t(x-5,cy+2.5,p,size=6.6,fill=SEC,anchor="end")
    s.t(x-5, y-6, nome, size=10, w=500, anchor="end")
def modulo(s,x,y,w,h,nome,sub=""):
    s.r(x,y,w,h,fill=F2,st=SEC,sw=1,rx=4,extra='stroke-dasharray="3 2"')
    s.t(x+w/2,y+h/2+(0 if sub else 3.5),nome,size=9.5,w=500,anchor="middle")
    if sub: s.t(x+w/2,y+h/2+13,sub,size=7.5,fill=SEC,anchor="middle")

def placa(v):
    W=640; H=480
    s=S()
    s.r(40,46,560,392,fill="#FBFCFD",st=AZ,sw=1.8,rx=10)
    for (x,y) in ((56,62),(584,62),(56,422),(584,422)): s.c(x,y,6,"#fff",AZ,1.2)
    titulo = "Placa V1 · Smart TON 1 a 4" if v==1 else "Placa V2 · Smart TON 100 a 400"
    s.t(320,388-8+30,"",8)
    # ---- topo
    if v==1:
        borne(s,92,92,"X11 · saídas TR",["GND","TR1","TR2","TR3","TR4"])
        borne(s,214,92,"X7 · analógicas",["AN1","GND","AN2"])
        borne(s,300,92,"X12 · entradas",["E6","E5","E4","E3","E2","E1","GND"])
    else:
        borne(s,60,92,"X11 · saídas TR",["GND","TR1","TR2","TR3","TR4"],pw=16)
        borne(s,146,92,"X77 · analógicas",["AN2","GND","AN1","AN_C2","AN_C1"],pw=24)
        borne(s,272,92,"X12 · entradas",["E8","E7","E6","E5","E4","E3","E2","E1"],pw=16)
        borne(s,406,92,"X14",["GND","SU+"],pw=19)
        borne(s,452,92,"X88 · PWM",["P8","P7","P6","P5","P4","P3","P2","P1"],pw=16)
    # ---- esquerda
    s.r(30,140,26,22,fill="#fff",st=AZ,rx=4); s.t(64,155,"USB-C",9,w=500)
    s.r(30,216,46,56,fill="#fff",st=AZ,rx=3); s.t(53,249,"RJ45",8.5,w=500,anchor="middle")
    s.t(84,242,"Ethernet",9,w=500); 
    s.r(100,150,46,28,fill=F2,st=SEC,rx=3); s.t(123,168,"microSD",7.5,anchor="middle",w=500)
    s.c(130,300,7,"#fff",AZ,1.2); s.t(142,304,"RESET",8,fill=SEC)
    # ---- centro
    modulo(s,200,172,120,90,"ESP32-S3","processador")
    modulo(s,350,162,120,70,"LoRa","modelos com rádio")
    s.c(250,150,7,"#fff",AZ,1.2); s.t(262,154,"BOOT",8,fill=SEC)
    # SMA
    s.r(470,178,26,14,fill="#E8C766",st=AZ,rx=2); s.t(500,189,"SMA (antena)",8,fill=SEC)
    # ---- direita
    if v==1:
        borne_v(s,560,232,"X8 PWM",["2","1"])
        borne_v(s,560,284,"X9 RS485",["2","1"])
    else:
        borne_v(s,560,258,"RS485 (A/B)",["",""])
    s.r(556,320,28,30,fill="#fff",st="#C0392B",sw=1.6,rx=3); s.t(570,339,"J1",9,w=500,anchor="middle")
    s.t(550,332,"5 V CC",9,w=500,fill="#C0392B",anchor="end"); s.t(550,344,"não ligar 12/24 V",7.2,fill="#C0392B",anchor="end")
    # ---- relés embaixo
    n = 6 if v==1 else 8
    pw = 16 if v==1 else 13.6
    gap = 10 if v==1 else 6
    tot = n*3*pw + (n-1)*gap
    x0 = 52 if v==2 else 70
    for i in range(n):
        x = x0 + i*(3*pw+gap)
        s.r(x+2,350,3*pw-4,24,fill=F2,st=LIN,rx=2)
        s.t(x+1.5*pw,366,f"RL{i+1}",7,fill=SEC,anchor="middle")
        lab = ["NA","C","NF"] if v==1 else ["","",""]
        borne(s,x,382,f"X{i+1}",lab,pw=pw,cor=VE,lab_above=False)
    s.t(320,30,titulo,12.5,w=500,anchor="middle")
    s.t(320,470,"Desenho a partir do layout da placa · relés só nos modelos 3/4" if v==1 else "Representação ilustrativa: posição e ordem dos pinos seguem a serigrafia da placa · relés só nos modelos 300/400",8.5,fill=SEC,anchor="middle")
    body="\n".join(s.o)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Lexend, sans-serif" role="img" aria-label="{titulo}: representação dos bornes">\n{body}\n</svg>'

def capa():
    # §1: as duas linhas lado a lado, vistas de frente, simplificadas
    s=S()
    def caixa(x,nome,linha,ne,nr,extras):
        s.r(x,20,270,170,fill="#FBFCFD",st=AZ,sw=1.8,rx=12)
        s.r(x,20,270,34,fill=AZ,st=AZ,rx=12); s.r(x,40,270,14,fill=AZ,st=AZ,rx=0)
        s.t(x+16,43,nome,13,fill="#fff",w=500)
        s.t(x+254,43,linha,9,fill="#B9F59A",anchor="end",w=500)
        # entradas
        s.t(x+16,74,f"{ne} entradas",8.5,fill=SEC)
        for i in range(ne): s.c(x+20+i*14,86,4.6,SM); s.c(x+20+i*14,86,1.8,"#fff")
        # relés
        s.t(x+16,112,f"{nr} relés",8.5,fill=SEC)
        for i in range(nr):
            s.r(x+16+i*30,118,26,20,fill=F2,st=SEC,rx=2)
            s.c(x+29+i*30,128,3,VE)
        # extras
        for j,e in enumerate(extras):
            s.r(x+16+j*84,152,78,22,fill="#fff",st=VC,rx=11)
            s.t(x+55+j*84,167,e,8.5,anchor="middle",w=500)
    caixa(30,"Smart TON 4","LINHA 1–4 · V1",6,6,["LoRa","RS485","Ethernet"])
    caixa(340,"Smart TON 400","LINHA 100–400 · V2",8,8,["LoRa · RS485","SU+ (SSU)","8 PWM"])
    s.t(320,210,"Representação ilustrativa, fora de escala.",9,fill=SEC,anchor="middle")
    body="\n".join(s.o)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 220" font-family="Lexend, sans-serif" role="img" aria-label="Smart TON 4 e Smart TON 400 lado a lado">\n{body}\n</svg>'

if __name__=="__main__":
    import sys
    open(sys.argv[1]+"/fig-placa-v1.svg","w").write(placa(1))
    open(sys.argv[1]+"/fig-placa-v2.svg","w").write(placa(2))
    open(sys.argv[1]+"/fig-linhas.svg","w").write(capa())
