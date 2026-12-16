import Link from 'next/link';
import { cn } from '@/lib/utils';
import { getSllPublishedResources } from './server/catalog';
import { TOOL_MATERIALS_RESOURCE_SLUG } from './tools/catalog';
import { JourneyPageHeader, journeyCard } from './components/sll-journey-parts';

type Tool = {
  title: string;
  description: string;
  /** Endereço fixo da plataforma. */
  href: string;
  /** Recurso que precisa estar publicado pro endereço abrir (senão a página dá 404). */
  requires: string;
  download?: boolean;
};

/**
 * Tela 10 do roteiro, em 2 grupos: as calculadoras e os materiais para baixar. As IAs no ChatGPT
 * (Fotógrafo, Anúncio Lucrativo, Artista de Loja e Mentora Pri) saíram desta tela a pedido do dono.
 * Fornecedores (SellBridge, com erro ao abrir) e os materiais "em breve" ficam escondidos até
 * funcionarem.
 */
const GROUPS: Array<{ key: string; title: string; tools: Tool[] }> = [
  {
    key: 'contas',
    title: 'Para fazer as contas',
    tools: [
      {
        title: 'Calculadora de preço Shopee',
        description: 'Por quanto cadastrar sem prejuízo.',
        href: '/sll/recursos/calculadora-shopee',
        requires: 'calculadora-preco-shopee',
      },
      {
        title: 'Simulador de descontos',
        description: 'Quanto sobra com desconto e cupom.',
        href: '/sll/recursos/simulador-descontos',
        requires: 'simulador-descontos',
      },
      {
        title: 'Calculadora de anúncios',
        description: 'Quanto pode gastar em anúncio por venda.',
        href: '/sll/recursos/calculadora-anuncios',
        requires: 'calculadora-anuncios',
      },
    ],
  },
  {
    key: 'materiais',
    title: 'Para baixar e consultar',
    tools: [
      {
        title: 'Guia das calculadoras (PDF)',
        description: 'Como preencher custos e entender o resultado.',
        href: '/api/sll/ferramentas/material/guia-ferramentas',
        requires: TOOL_MATERIALS_RESOURCE_SLUG,
        download: true,
      },
      {
        title: 'Planilha de custos e lucro (Excel)',
        description: 'Registre custos e simule uma venda.',
        href: '/api/sll/ferramentas/material/planilha-custos',
        requires: TOOL_MATERIALS_RESOURCE_SLUG,
        download: true,
      },
    ],
  },
];

const toolClass = cn(
  journeyCard,
  'h-full gap-1 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors',
);

export async function SllNewTools() {
  const resources = await getSllPublishedResources();
  const bySlug = new Map(resources.map((resource) => [resource.slug, resource]));
  const groups = GROUPS.map((group) => ({
    ...group,
    tools: group.tools.filter((tool) => {
      // Só aparece quando o recurso que o endereço precisa está publicado (os materiais também
      // precisam de um destino), pra não mostrar link que abre "página não encontrada".
      const required = bySlug.get(tool.requires);
      return (
        Boolean(required) &&
        (tool.requires !== TOOL_MATERIALS_RESOURCE_SLUG || Boolean(required?.destination))
      );
    }),
  })).filter((group) => group.tools.length > 0);

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Ferramentas' }]}
        title="Ferramentas: separadas pelo que você quer fazer"
      />
      {groups.map((group) => (
        <section
          key={group.key}
          aria-labelledby={`tools-${group.key}`}
          className="@container flex flex-col gap-3"
        >
          <h2 id={`tools-${group.key}`} className="text-body font-semibold text-foreground">
            {group.title}
          </h2>
          <ul className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
            {group.tools.map((tool) => (
              <li key={tool.title} className="flex min-w-0 flex-col">
                {tool.download ? (
                  <a href={tool.href} className={toolClass}>
                    <span className="text-body font-semibold text-foreground">{tool.title}</span>
                    <span className="text-sm text-muted-foreground">{tool.description}</span>
                  </a>
                ) : (
                  <Link href={tool.href} className={toolClass}>
                    <span className="text-body font-semibold text-foreground">{tool.title}</span>
                    <span className="text-sm text-muted-foreground">{tool.description}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
