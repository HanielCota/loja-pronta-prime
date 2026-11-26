import type { AdminQuery } from './admin-query';

type Fields = Readonly<Record<string, string>>;
type Section = { key: string; title: string; fields: Fields };

type Presentation = {
  heading?: string;
  fields: Fields;
  sections?: readonly Section[];
};

const organization: Presentation = {
  heading: 'name',
  fields: {
    kind: 'Tipo de organização',
    'subscription.plan': 'Plano',
    'subscription.status': 'Assinatura',
    'subscription.periodEnd': 'Fim do período',
    'subscription.cancelAtPeriodEnd': 'Cancela ao fim do período',
    createdAt: 'Criada em',
  },
};

const totals = {
  'totals.revenueCents': 'Receita',
  'totals.costCents': 'Custo',
  'totals.marketplaceFeeCents': 'Taxas do marketplace',
  'totals.refundsCents': 'Reembolsos',
  'totals.returnsCents': 'Devoluções',
  'totals.commissionsCents': 'Comissões',
  'totals.platformFeeCents': 'Taxas da plataforma',
  'totals.profitCents': 'Lucro',
  'totals.pendingCostRevenueCents': 'Receita com custo pendente',
};

function presentationForList(view: AdminQuery['view'], details: boolean): Presentation {
  switch (view) {
    case 'organizacoes':
    case 'organizacao':
      return organization;
    case 'lojas':
      return {
        heading: 'name',
        fields: { marketplace: 'Marketplace', status: 'Situação', connectedAt: 'Conectada em' },
      };
    case 'catalogo':
      return {
        heading: 'title',
        fields: {
          sku: 'Código',
          'supplier.name': 'Fornecedor',
          'category.name': 'Categoria',
          costCents: 'Custo',
          suggestedPriceCents: 'Preço sugerido',
          stock: 'Estoque',
          alreadyPublished: 'Já publicado',
          ...(details ? { description: 'Descrição' } : {}),
        },
      };
    case 'anuncios':
      return {
        heading: 'title',
        fields: {
          sku: 'Código',
          status: 'Situação',
          priceCents: 'Preço',
          costCents: 'Custo',
          stock: 'Estoque',
          unitsSoldLast30Days: 'Vendas em 30 dias',
          createdAt: 'Criado em',
          updatedAt: 'Atualizado em',
        },
        sections: details
          ? [
              {
                key: 'targets',
                title: 'Publicações por loja',
                fields: {
                  storeName: 'Loja',
                  marketplace: 'Marketplace',
                  status: 'Situação',
                  publishedAt: 'Publicação',
                  errorReason: 'Motivo do erro',
                },
              },
            ]
          : [],
      };
    case 'pedidos':
      return {
        heading: 'externalOrderId',
        fields: {
          storeName: 'Loja',
          buyerName: 'Comprador',
          status: 'Situação',
          orderedAt: 'Data do pedido',
          paidAt: 'Pagamento',
          deliveredAt: 'Entrega',
          itemsSummary: 'Itens',
          ...(details
            ? totals
            : { 'totals.revenueCents': 'Receita', 'totals.profitCents': 'Lucro' }),
        },
        sections: details
          ? [
              {
                key: 'items',
                title: 'Itens',
                fields: {
                  title: 'Produto',
                  quantity: 'Quantidade',
                  unitPriceCents: 'Preço unitário',
                  unitCostCents: 'Custo unitário',
                },
              },
              {
                key: 'adjustments',
                title: 'Ajustes',
                fields: {
                  type: 'Tipo',
                  amountCents: 'Valor',
                  reason: 'Motivo',
                  createdAt: 'Data',
                },
              },
            ]
          : [],
      };
    case 'historico':
      return {
        fields: {},
        sections: [
          {
            key: 'statusChanges',
            title: 'Mudanças de situação',
            fields: { status: 'Situação', at: 'Data' },
          },
          {
            key: 'claims',
            title: 'Reclamações',
            fields: {
              externalClaimId: 'Protocolo',
              status: 'Situação',
              type: 'Tipo',
              openedAt: 'Abertura',
              closedAt: 'Encerramento',
              actionDueAt: 'Prazo da ação',
              problem: 'Problema',
              resolutionReason: 'Resolução',
              returnStatus: 'Situação da devolução',
              returnTrackingCode: 'Rastreio da devolução',
            },
          },
        ],
      };
    case 'financeiro':
      return {
        fields: {
          'period.from': 'Início',
          'period.to': 'Fim',
          orders: 'Pedidos',
          cancelledOrders: 'Cancelados',
          pendingCostOrders: 'Pedidos com custo pendente',
          averageTicketCents: 'Valor médio por pedido',
          ...totals,
        },
      };
    case 'chamados':
      return {
        heading: 'subject',
        fields: {
          status: 'Situação',
          category: 'Categoria',
          priority: 'Prioridade',
          createdAt: 'Abertura',
          updatedAt: 'Atualização',
          awaitingSince: 'Aguardando desde',
          ...(details
            ? {
                storeName: 'Loja',
                createdByName: 'Aberto por',
                assigneeName: 'Responsável',
                closedAt: 'Encerramento',
                firstResponseAt: 'Primeira resposta',
                rating: 'Avaliação',
                ratingComment: 'Comentário da avaliação',
              }
            : {}),
        },
        sections: details
          ? [
              {
                key: 'messages',
                title: 'Mensagens',
                fields: {
                  authorName: 'Autor',
                  fromSupport: 'Do suporte',
                  createdAt: 'Data',
                  body: 'Mensagem',
                },
              },
            ]
          : [],
      };
    case 'fornecedores':
      return details
        ? {
            heading: 'title',
            fields: {
              sku: 'Código',
              color: 'Cor',
              size: 'Tamanho',
              active: 'Ativo',
              reviewStatus: 'Revisão',
              costCents: 'Custo',
              suggestedPriceCents: 'Preço sugerido',
              stock: 'Estoque',
              reservedStock: 'Reservado',
            },
          }
        : {
            heading: 'name',
            fields: {
              niche: 'Nicho',
              description: 'Descrição',
              city: 'Cidade',
              state: 'Estado',
              active: 'Ativo',
              approvalStatus: 'Aprovação',
              private: 'Catálogo particular',
              acceptWithinHours: 'Prazo para aceitar (horas)',
              dispatchWithinHours: 'Prazo para despachar (horas)',
            },
          };
    case 'chave':
      return { fields: {} };
  }
}

export function sellBridgeAdminPresentation({ view, recordId }: AdminQuery) {
  return presentationForList(view, Boolean(recordId));
}
