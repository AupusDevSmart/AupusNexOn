# Padrão visual do NexON web (NEXON-168)

Toda tela segue o mesmo esqueleto; o conteúdo do meio muda conforme a função da tela.

```
Layout > Layout.Main > div.flex.flex-col.w-full (sm:h-full em listagem)
  TitleCard        título (caixa de frase), descrição curta sem jargão, icon, count, onBack, actions (abas)
  Filtros          div.flex.flex-col.lg:flex-row.gap-3.mb-6
                     BaseFilters (flex-1) · BotaoAtualizar · ação principal btn-minimal-primary
  FiltroAtivo      filtro que veio de outra tela / URL (chip com X)
  KpiFaixa         só em tela operacional (supervisório, chamados, aparelhos, BDO)
  Conteúdo         BaseTable (listagem) | Painel (blocos) | grade de Painéis (lg:grid-cols-2/3)
```

## Componentes (`@/core/components/common/padrao`)

| Componente | Quando |
|---|---|
| `Painel` | Todo bloco com título. Substitui `Card` + `CardHeader` montado à mão. `semPadding` para tabela/gráfico. |
| `Secao` / `Campo` | Subtítulo e par rótulo/valor em folhas de detalhe e formulários. |
| `KpiFaixa` + `Kpi` | Indicadores no topo. `tom` só quando o número pede atenção. `onClick` filtra. |
| `StatusBadge` | Todo status: `sucesso`, `aviso`, `perigo`, `info`, `neutro`; `ponto` para online/offline. |
| `EstadoVazio` / `EstadoErro` | Lista/painel sem dado e falha de carga. Sempre com a próxima ação. |
| `Aviso` | Contexto que fica na tela ("falta configurar X"). Resultado de ação vai por toast. |
| `FiltroAtivo` | Filtro herdado de link/URL. |
| `BotaoAtualizar` | Atualizar: só ícone, com dica. |
| `BaseTable` | `error` + `onRetry`, `emptyDescription`, `emptyAction` (ex.: "Limpar filtros"). |

## Regras

- **Cor só por token**: `bg-card`, `border`, `text-muted-foreground`, `text-foreground`, tons `nx-tom-*`
  (via componentes). Nada de `bg-gray-800`, `text-blue-500`, `bg-amber-50`, hex solto, `dark:` manual.
  Exceção: desenho de diagrama/mapa/gráfico, que usa a paleta do gráfico.
- **Raio único** `rounded-md`. Sem `shadow-lg`/`shadow-xl` em bloco de página. Sem `backdrop-blur`.
- **Texto em caixa de frase**: "Nova planta", "Regras de logs". Sem caixa alta em título.
- **Tipografia**: título de página `text-2xl font-bold` (TitleCard); título de painel `text-sm font-semibold`;
  corpo `text-sm`; apoio `text-xs text-muted-foreground`. Evitar `text-[Npx]`.
- **Feedback**: `toast` (sonner / use-toast) para salvou/falhou; `AlertDialog` para confirmar. Nunca
  `window.alert/confirm/prompt`.
- **Carregando**: `Skeleton` com o formato do conteúdo; spinner só dentro de botão.
- **Detalhe** abre em folha lateral (`DialogContent`), cadastro em `BaseModal`.
