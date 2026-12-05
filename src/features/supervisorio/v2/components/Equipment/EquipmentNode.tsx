/**
 * EQUIPMENT NODE - Renderização de Equipamento no Diagrama
 *
 * Responsabilidades:
 * - Renderiza ícone SVG do equipamento
 * - Renderiza label (nome/tag)
 * - Renderiza portas de conexão (top/bottom/left/right)
 * - Gerencia drag and drop
 * - Gerencia seleção
 * - Gerencia click em portas (para conectar)
 */

import React, { MouseEvent, useMemo } from 'react';
import { Equipment, PortPosition } from '../../types/diagram.types';
import { useDiagramStore } from '../../hooks/useDiagramStore';
import {
  getEquipmentSizeInPixels,
  gridToPixels,
  PORT,
  LABEL,
  SELECTION,
  getThemeColors, ICON_SCALE } from '../../utils/diagramConstants';
import { EquipmentIconWrapper } from '../icons/EquipmentIconFactory';
import { DiagramaPontosBox } from '@/features/supervisorio/sinoptico/components/DiagramaPontosBox';
import { useDisjuntorEstado } from '../../hooks/useDisjuntorEstado';
import { useAlarmesUnidade } from '@/features/supervisorio/sinoptico/hooks/useAlarmesUnidade';
import './EquipmentNode.css';

interface EquipmentNodeProps {
  equipment: Equipment;
  onClick?: (equipment: Equipment) => void;
  onDoubleClick?: (equipment: Equipment) => void;
}

const EquipmentNodeImpl: React.FC<EquipmentNodeProps> = ({ equipment, onClick, onDoubleClick }) => {
  const theme = useDiagramStore(state => state.theme);
  const editor = useDiagramStore(state => state.editor);
  const selectEquipamento = useDiagramStore(state => state.selectEquipamento);
  const toggleSelectEquipamento = useDiagramStore(state => state.toggleSelectEquipamento);
  const startDraggingEquipamento = useDiagramStore(state => state.startDraggingEquipamento);
  const endDraggingEquipamento = useDiagramStore(state => state.endDraggingEquipamento);
  const updateEquipamentoPosition = useDiagramStore(state => state.updateEquipamentoPosition);
  const updateEquipamentoLabelOffset = useDiagramStore(state => state.updateEquipamentoLabelOffset);
  const startConnecting = useDiagramStore(state => state.startConnecting);
  const finishConnecting = useDiagramStore(state => state.finishConnecting);

  const [isDraggingLabel, setIsDraggingLabel] = React.useState(false);
  const [labelDragStart, setLabelDragStart] = React.useState<{x: number; y: number} | null>(null);

  const themeColors = getThemeColors(theme);
  const size = getEquipmentSizeInPixels(equipment.tipo);

  // Status do disjuntor (vermelho=fechado / verde=aberto). O dado vem do relé
  // que lê os auxiliares 52a/52b — ver useDisjuntorEstado. Hook chamado sempre
  // (id null quando não é disjuntor) pra não quebrar a ordem dos hooks.
  const ehDisjuntor = /DISJUNTOR|SOFT/i.test(
    `${equipment.categoria ?? ''} ${equipment.tipo ?? ''}`,
  );
  const { estado: estadoDisjuntor } = useDisjuntorEstado(
    ehDisjuntor ? equipment.id : null,
  );

  // Saúde do equipamento: alarme ativo → símbolo muda de cor (trip = CRITICA
  // pisca em vermelho; ALTA = laranja). Reusa os alarmes da unidade (mesma fonte
  // do painel "Alarmes ativos"); o React Query dedupe → 1 request por unidade
  // mesmo com N nós. Só pinta alarme ATIVO: reconhecido (ACK, reconhecido_em) ou
  // resolvido não pinta — mesmo modelo do vermelho no COA.
  const { data: alarmesUnidade = [] } = useAlarmesUnidade(equipment.unidadeId, 50);
  const alarmeSeveridade = useMemo<'CRITICA' | 'ALTA' | null>(() => {
    const id = equipment.id.trim();
    let sev: 'CRITICA' | 'ALTA' | null = null;
    for (const a of alarmesUnidade) {
      if ((a as any)?.equipamento?.id?.trim() !== id) continue;
      if (a.reconhecido_em) continue;
      const s = String((a as any)?.severidade || '').toUpperCase();
      if (s === 'CRITICA') return 'CRITICA';
      if (s === 'ALTA') sev = 'ALTA';
    }
    return sev;
  }, [alarmesUnidade, equipment.id]);
  const alarmeCor = alarmeSeveridade === 'CRITICA' ? '#ef4444' : alarmeSeveridade === 'ALTA' ? '#f97316' : null;

  // Estado do disjuntor vira COR DO PRÓPRIO SÍMBOLO (caixa sólida, estilo SCADA):
  // fechado=vermelho, aberto=verde, indeterminado=cinza. SEM status (nenhum relé
  // vinculado / sem telemetria) também fica CINZA — pedido do dono: "quando não
  // tiver status, preencher de cinza" (só o que tem posição conhecida ganha cor).
  const corEstadoDisjuntor =
    estadoDisjuntor === 'fechado' ? '#ef4444'
    : estadoDisjuntor === 'aberto' ? '#22c55e'
    : estadoDisjuntor === 'indeterminado' ? '#9ca3af'
    : estadoDisjuntor === 'sem_fonte' ? '#9ca3af'
    : estadoDisjuntor === 'sem_comunicacao' ? '#9ca3af'
    : null;

  // Para junction points, centralizar no vértice
  const isJunctionPoint = equipment.tipo === 'JUNCTION_POINT';
  const x = isJunctionPoint
    ? gridToPixels(equipment.posicaoX) - size.width / 2
    : gridToPixels(equipment.posicaoX);
  const y = isJunctionPoint
    ? gridToPixels(equipment.posicaoY) - size.height / 2
    : gridToPixels(equipment.posicaoY);

  const isSelected = useMemo(
    () => editor.selectedEquipmentIds.includes(equipment.id),
    [editor.selectedEquipmentIds, equipment.id]
  );

  const isConnecting = editor.mode === 'connecting';
  const isDragging = editor.draggingEquipmentId === equipment.id;

  // ==========================================================================
  // DRAG AND DROP
  // ==========================================================================

  const handleMouseDown = (e: MouseEvent<SVGGElement>) => {
    e.stopPropagation();

    // Modo VIEW: Chamar callback onClick se fornecido
    if (editor.mode === 'view') {
      if (onClick) {
        onClick(equipment);
      }
      return;
    }

    // Modo EDIT: Drag and drop
    if (editor.mode !== 'edit') return;

    // Calcular offset do mouse relativo ao equipamento usando coordenadas SVG
    const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement);
    if (!svg) return;

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;

    const svgP = pt.matrixTransform(svg.getScreenCTM()?.inverse());

    // Offset em coordenadas SVG
    const offset = {
      x: svgP.x - x,
      y: svgP.y - y,
    };

    const multi = e.shiftKey || e.ctrlKey || e.metaKey;
    if (multi) {
      // shift/ctrl-click: alterna este equipamento na seleção (multi-seleção)
      toggleSelectEquipamento(equipment.id);
    } else if (!editor.selectedEquipmentIds.includes(equipment.id)) {
      // clique simples em item NÃO selecionado: seleção única
      selectEquipamento(equipment.id);
    }
    // clique simples em item JÁ selecionado mantém a seleção → permite arrastar o grupo todo
    startDraggingEquipamento(equipment.id, offset);
  };

  const handleMouseUp = () => {
    if (isDragging) {
      endDraggingEquipamento();
    }
  };

  // ==========================================================================
  // PORTAS (CONEXÃO)
  // ==========================================================================

  const handlePortClick = (porta: PortPosition, e: MouseEvent) => {
    e.stopPropagation();

    console.log('[EquipmentNode] Port clicked:', {
      equipment: equipment.nome,
      porta,
      currentMode: editor.mode,
      connectingFrom: editor.connectingFrom,
    });

    if (editor.mode === 'connecting' && editor.connectingFrom) {
      // Finalizar conexão
      console.log('[EquipmentNode] Finishing connection');
      finishConnecting(equipment.id, porta);
    } else {
      // Iniciar conexão
      console.log('[EquipmentNode] Starting connection');
      startConnecting(equipment.id, porta);
    }
  };

  const renderPort = (porta: PortPosition) => {
    const portPos = PORT.POSITIONS[porta];
    const portX = portPos.x * size.width;
    const portY = portPos.y * size.height;

    return (
      <circle
        key={porta}
        cx={portX}
        cy={portY}
        r={6}
        fill={isConnecting ? PORT.COLOR_ACTIVE : PORT.COLOR}
        stroke="white"
        strokeWidth="2"
        className="equipment-port"
        onClick={e => handlePortClick(porta, e)}
        style={{ cursor: 'pointer' }}
      />
    );
  };

  // ==========================================================================
  // LABEL DRAG
  // ==========================================================================

  // Adicionar listeners de mouse globais quando começar a arrastar
  React.useEffect(() => {
    if (!isDraggingLabel) return;

    const handleMouseMove = (e: globalThis.MouseEvent) => {
      if (!labelDragStart) return;

      // Obter referência ao SVG
      const svgElement = document.querySelector<SVGSVGElement>('.diagram-viewport-container svg');
      if (!svgElement) return;

      const pt = svgElement.createSVGPoint();
      pt.x = e.clientX;
      pt.y = e.clientY;

      const svgP = pt.matrixTransform(svgElement.getScreenCTM()?.inverse());

      // Calcular delta do movimento
      const deltaX = svgP.x - labelDragStart.x;
      const deltaY = svgP.y - labelDragStart.y;

      // Atualizar offset do label. Nome na posição automática (diagonal) vira 'diag'
      // explícito ao arrastar — senão o offset seria somado à base antiga (topo) e pulava.
      const newOffsetX = (equipment.labelOffsetX || 0) + deltaX;
      const newOffsetY = (equipment.labelOffsetY || 0) + deltaY;

      updateEquipamentoLabelOffset(equipment.id, newOffsetX, newOffsetY, labelAuto(equipment) ? 'diag' : undefined);

      // Atualizar ponto de início para próximo movimento
      setLabelDragStart({ x: svgP.x, y: svgP.y });
    };

    const handleMouseUp = () => {
      setIsDraggingLabel(false);
      setLabelDragStart(null);
    };

    // Adicionar listeners ao document
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingLabel, labelDragStart, equipment.id, equipment.labelOffsetX, equipment.labelOffsetY, updateEquipamentoLabelOffset]);

  const handleLabelMouseDown = (e: MouseEvent<SVGGElement>) => {
    e.stopPropagation();
    e.preventDefault();

    // Só permitir drag em modo edit
    if (editor.mode !== 'edit') return;

    const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement);
    if (!svg) return;

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;

    const svgP = pt.matrixTransform(svg.getScreenCTM()?.inverse());

    setIsDraggingLabel(true);
    setLabelDragStart({ x: svgP.x, y: svgP.y });
  };

  // ==========================================================================
  // LABEL
  // ==========================================================================

  const renderLabel = () => {
    const labelText = equipment.tag || equipment.nome;

    // Posição do label baseado em labelPosition
    let labelX = size.width / 2;
    let labelY = -LABEL.OFFSET;
    let textAnchor: 'start' | 'middle' | 'end' = 'middle';

    switch (labelAuto(equipment) ? 'diag' : equipment.labelPosition) {
      case 'diag':
        // diagonal inferior direita: fora do caminho das linhas (que chegam em cima/embaixo no centro)
        labelX = size.width * 0.7;
        labelY = size.height + LABEL.FONT_SIZE;
        textAnchor = 'start';
        break;
      case 'bottom':
        labelY = size.height + LABEL.OFFSET + LABEL.FONT_SIZE;
        break;
      case 'left':
        labelX = -LABEL.OFFSET;
        labelY = size.height / 2;
        textAnchor = 'end';
        break;
      case 'right':
        labelX = size.width + LABEL.OFFSET;
        labelY = size.height / 2;
        textAnchor = 'start';
        break;
      default: // 'top'
        break;
    }

    // Aplicar offset customizado
    labelX += (equipment.labelOffsetX || 0);
    labelY += (equipment.labelOffsetY || 0);

    const isDraggable = editor.mode === 'edit';

    return (
      <g className="equipment-label-group">
        {/* Handle visual para drag (visível apenas em modo edit) */}
        {isDraggable && (
          <circle
            cx={labelX}
            cy={labelY - LABEL.FONT_SIZE / 2}
            r={4}
            fill={themeColors.labelColor}
            opacity={0.5}
            pointerEvents="none"
          />
        )}

        {/* Área clicável para drag do label */}
        <text
          x={labelX}
          y={labelY}
          fontSize={LABEL.FONT_SIZE}
          fontFamily={LABEL.FONT_FAMILY}
          fill={alarmeCor ?? themeColors.labelColor}
          textAnchor={textAnchor}
          className="equipment-label"
          onMouseDown={isDraggable ? handleLabelMouseDown : undefined}
          style={{
            cursor: isDraggable ? 'move' : 'default',
            userSelect: 'none'
          }}
          pointerEvents={isDraggable ? 'auto' : 'none'}
        >
          {labelText}
        </text>
      </g>
    );
  };

  // ==========================================================================
  // ÍCONE
  // ==========================================================================

  // Ícone renderizado como SVG NATIVO (nested <svg>), NÃO mais em <foreignObject>.
  // Motivo: foreignObject é HTML dentro do SVG — não recolore de forma confiável e,
  // principalmente, NÃO rasteriza no export (PNG/SVG). Como todos os ícones agora são
  // inline SVG monocromáticos (currentColor), embutir direto no <g> os torna
  // recoloríveis pelo tema e serializáveis para exportação.
  const renderIcon = () => {
    // Escala o símbolo sobre o centro do nó pra ocupar mais o quadro (pedido do
    // dono: "tudo um pouco maior"). Feito aqui (1 lugar) em vez de nos 14 ícones.
    // Junction point não escala (é um ponto pequeno por definição).
    const cx = size.width / 2;
    const cy = size.height / 2;
    const transform = isJunctionPoint
      ? undefined
      : `translate(${cx} ${cy}) scale(${ICON_SCALE}) translate(${-cx} ${-cy})`;
    return (
      <g
        pointerEvents="none"
        transform={transform}
        filter={isJunctionPoint ? undefined : 'url(#unifilar-node-shadow)'}
      >
        <EquipmentIconWrapper
          categoria={equipment.categoria} // Usar categoria primeiro (ex: "CHAVE", "INVERSOR_PV")
          tipo={equipment.tipo} // Fallback para tipo se categoria não existir
          width={size.width}
          height={size.height}
          color={ehDisjuntor && corEstadoDisjuntor ? corEstadoDisjuntor : themeColors.iconColor}
          estado={estadoDisjuntor === 'aberto' || estadoDisjuntor === 'fechado' ? estadoDisjuntor : null}
        />
      </g>
    );
  };

  // ==========================================================================
  // ESTADO DO DISJUNTOR → cor do próprio símbolo (ver corEstadoDisjuntor +
  // renderIcon). Antes era um anel/faixa em volta + rótulo; agora é só a cor.
  // ==========================================================================

  // ==========================================================================
  // SELEÇÃO
  // ==========================================================================

  // Anel de saúde: equipamento com alarme ativo muda de cor (trip pisca vermelho).
  const renderHealthRing = () => {
    if (!alarmeCor) return null;
    return (
      <rect
        x={-7}
        y={-7}
        width={size.width + 14}
        height={size.height + 14}
        rx={7}
        fill="none"
        stroke={alarmeCor}
        strokeWidth={3}
        pointerEvents="none"
        className="health-ring"
      >
        {alarmeSeveridade === 'CRITICA' && (
          <animate attributeName="opacity" values="1;0.35;1" dur="1.05s" repeatCount="indefinite" />
        )}
      </rect>
    );
  };

  const renderSelectionBox = () => {
    if (!isSelected) return null;

    return (
      <rect
        x={-2}
        y={-2}
        width={size.width + 4}
        height={size.height + 4}
        fill="none"
        stroke={SELECTION.COLOR}
        strokeWidth={SELECTION.STROKE_WIDTH}
        strokeDasharray="4 2"
        className="selection-box"
        pointerEvents="none"
      />
    );
  };

  // ==========================================================================
  // RENDERIZAÇÃO
  // ==========================================================================

  return (
    <g
      className={`equipment-node ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''}`}
      transform={`translate(${x}, ${y})`}
    >
      {/* Seleção */}
      {renderSelectionBox()}

      {/* Área de clique invisível (apenas sobre o equipamento, não sobre todo o espaço) */}
      <rect
        x={0}
        y={0}
        width={size.width}
        height={size.height}
        fill="transparent"
        style={{ cursor: editor.mode === 'edit' ? (isDragging ? 'grabbing' : 'grab') : 'pointer' }}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onDoubleClick={onDoubleClick ? () => onDoubleClick(equipment) : undefined}
      />

      {/* Ícone (ocultar junction points no modo view) */}
      {!(isJunctionPoint && editor.mode === 'view') && renderIcon()}

      {/* Anel de saúde (alarme/trip ativo) — equipamento muda de cor */}
      {renderHealthRing()}

      {/* Label (ocultar para junction points no modo view) */}
      {!(isJunctionPoint && editor.mode === 'view') && renderLabel()}

      {/* Caixas de dados (R8) — apenas no modo view e fora de junction points */}
      {editor.mode === 'view' && !isJunctionPoint && (
        <DiagramaPontosBox equipment={equipment} />
      )}

      {/* Portas (visíveis no modo edit ou connecting) */}
      {(editor.mode === 'edit' || editor.mode === 'connecting') && (
        <g className="ports">
          {isJunctionPoint ? (
            // Ponto de juncao: UM unico no central que recebe ligacao das 4 direcoes
            // (todas as portas da juncao convergem no centro — ver getPortPoint).
            <circle
              cx={size.width / 2}
              cy={size.height / 2}
              r={6}
              fill={isConnecting ? PORT.COLOR_ACTIVE : PORT.COLOR}
              stroke="white"
              strokeWidth="2"
              className="equipment-port"
              onClick={e => handlePortClick('bottom', e)}
              style={{ cursor: 'pointer' }}
            />
          ) : (
            <>
              {renderPort('top')}
              {renderPort('bottom')}
              {renderPort('left')}
              {renderPort('right')}
            </>
          )}
        </g>
      )}
    </g>
  );
};

// Memo: durante o arrasto so o no movido (e as conexoes) re-renderiza — os demais
// nos sao pulados (props estaveis), eliminando o re-render de todos os icones por frame.
/**
 * Nome sem posição escolhida (padrão 'top' e nunca arrastado) → diagonal inferior
 * direita. No topo ele ficava em cima da linha que chega no equipamento.
 * Quem já foi arrastado (tem offset) mantém onde está.
 */
const labelAuto = (eq: { labelPosition?: string; labelOffsetX?: number; labelOffsetY?: number }) =>
  (!eq.labelPosition || eq.labelPosition === 'top') && !eq.labelOffsetX && !eq.labelOffsetY;

export const EquipmentNode = React.memo(EquipmentNodeImpl);
