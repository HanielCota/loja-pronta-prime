export type PatchNoteDay = {
  date: string;
  changes: readonly {
    kind: 'Novo' | 'Melhoria' | 'Correção';
    title: string;
    description: string;
  }[];
};

/** Curated daily notes, newest first. Dates follow America/Sao_Paulo. */
export const patchNotes: readonly PatchNoteDay[] = [
  {
    date: '2026-12-28',
    changes: [
      {
        kind: 'Novo',
        title: 'Gravação da Mentoria de 23/12',
        description:
          'Após a atualização, a gravação da live de 23/12 da Mentoria C/ Zé Mauro aparecerá junto das outras gravações. As gravações que o admin já removeu ou editou continuam como estão.',
      },
    ],
  },
  {
    date: '2026-12-21',
    changes: [
      {
        kind: 'Correção',
        title: 'Salvar uma aluna no painel não apaga mais a função dela',
        description:
          'Corrigir só o nome de uma aluna no painel apagava a função “aluna” da conta. Com isso ela não conseguia entrar com a senha inicial, não recebia o e-mail de primeiro acesso e perdia o benefício do SellBridge. Agora a função fica, e as contas que já tinham perdido voltam ao normal quando esta versão for ao ar.',
      },
      {
        kind: 'Correção',
        title: 'Visita da equipe em Minha loja só mostra a situação',
        description:
          'Ao entrar na conta de uma aluna, a página Minha loja não liga mais a loja na Shopee, não envia a conta ao SellBridge e não marca o aviso de fim como visto. Antes, abrir a página na visita podia fazer essas coisas no lugar da aluna.',
      },
      {
        kind: 'Correção',
        title: 'Conta bloqueada não publica loja automática',
        description:
          'Conta bloqueada pelo admin não envia mais o CPF ao SellBridge nem publica a loja. Se o bloqueio sair e a aluna ainda tiver acesso, a loja volta para a fila. Tirar o acesso à Loja Pronta no painel também apaga o CPF guardado.',
      },
      {
        kind: 'Correção',
        title: '“Aprovar e publicar” aprova a loja que está na tela',
        description:
          'Se a marca, o modelo ou os produtos mudaram depois que a página foi aberta, a aprovação para e pede para conferir de novo. Aprovar, tentar de novo, trocar o modelo e ligar o piloto automático conferem se a pessoa ainda tem permissão, e o histórico é gravado junto.',
      },
      {
        kind: 'Correção',
        title: 'Loja automática mais segura contra repetição',
        description:
          'Uma resposta incompleta do SellBridge não encerra mais a montagem como falha: a plataforma repete o mesmo pedido, sem anúncio duplicado. Produto já publicado não volta a aparecer como falha nem é enviado de novo em “Tentar de novo”. Depois de tentar de novo, o aviso de fim volta a aparecer para a aluna. Os botões de ligar e conferir a loja têm limite de toques seguidos, e o CPF é apagado depois de recusas repetidas do SellBridge.',
      },
      {
        kind: 'Melhoria',
        title: 'Lista de lojas automáticas mais rápida',
        description:
          'A lista de Lojas automáticas carrega menos dados e nunca esconde lojas que esperam aprovação ou tiveram problema, mesmo com muitas lojas. O desconto dos modelos aceita no banco só os degraus da tela (5% a 30%).',
      },
      {
        kind: 'Correção',
        title: 'Trocar o e-mail de uma conta encerra as sessões abertas',
        description:
          'Ao trocar o e-mail de uma conta no painel, as sessões abertas dela são encerradas. Quem é da equipe só volta a usar o painel depois de confirmar o e-mail novo. O controle de esconder alguém em “Online agora” continua com a mesma pessoa, agora só com o e-mail confirmado.',
      },
      {
        kind: 'Correção',
        title: 'Compras da Hotmart com e-mail trocado',
        description:
          'Compras em que a Hotmart trocou o e-mail da compradora voltam a ser reprocessadas quando ficam pendentes. Um aviso mais antigo com a data da compra agora completa a data que faltava, sem mudar a situação da compra.',
      },
      {
        kind: 'Melhoria',
        title: 'Mais proteção nas páginas e nos envios',
        description:
          'Política de segurança mais restrita em todas as páginas. Downloads das Ferramentas do SLL conferem a sessão e o acesso de novo antes de enviar o arquivo. Imagens das mudanças da loja são conferidas pelo formato real. Erros enviados pelo navegador têm um limite próprio e não escondem mais os erros do servidor.',
      },
    ],
  },
  {
    date: '2026-12-18',
    changes: [
      {
        kind: 'Novo',
        title: 'Promoção nos modelos de loja',
        description:
          'Em Modelos de loja, cada modelo agora tem a parte “3. A promoção”: sem promoção ou um desconto de 5% a 30% em todos os produtos. Quando a loja automática vai para a Shopee com esse modelo, o SellBridge cria a promoção sozinho depois que os produtos estão no ar. Ela começa uma hora depois (regra da Shopee) e dura quase 6 meses. Só vale depois que a nova versão do SellBridge estiver no ar. Banner continua sendo feito na mão.',
      },
      {
        kind: 'Melhoria',
        title: 'Loja automática com o logo da aluna e até 20 produtos',
        description:
          'Quando a aluna já fez a marca, a loja automática agora vai para a Shopee também com o logo dela, além do nome e do texto. Sem marca, a loja sai sem logo, como antes. Os modelos com mais de 5 produtos também passam a publicar: antes, o SellBridge aceitava só 5 e recusava a loja inteira. As duas coisas só valem depois que a nova versão do SellBridge estiver no ar. Banner e promoção ainda não sobem sozinhos.',
      },
      {
        kind: 'Correção',
        title: 'Emojis na descrição não travam mais o envio da loja',
        description:
          'O SellBridge não aceita emoji na descrição de produto e recusava a loja inteira. Na loja automática, os emojis agora saem da descrição antes do envio. Na revisão dos anúncios, a tela avisa “Tire os emojis da descrição” em vez de um erro geral, e as sugestões de texto chegam sem emoji.',
      },
      {
        kind: 'Correção',
        title: 'Lojas automáticas que paravam com “validation_failed”',
        description:
          'Algumas lojas automáticas não publicavam nada e mostravam o motivo “validation_failed”, mesmo depois de “Tentar de novo”. O modelo da loja guardava o código antigo de um produto que o fornecedor passou a vender com tamanhos e cores, e o SellBridge recusava o pedido inteiro. Agora a loja usa o código atual do produto. Produto que o SellBridge não aceitaria (título ou descrição curtos demais, ou com grade enquanto a publicação com grade está desligada) fica de fora, e os outros seguem. Depois desta versão no ar, é só clicar em “Tentar de novo” nas lojas que pararam assim.',
      },
    ],
  },
  {
    date: '2026-12-16',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Curso do Zé Mauro com a logo da Escala Shop',
        description:
          'Nas telas do curso do Zé Mauro, o menu lateral e a barra do topo do celular mostram a logo da Escala Shop no lugar do mascote. As outras áreas continuam com o mascote.',
      },
      {
        kind: 'Melhoria',
        title: 'Lojas automáticas em páginas',
        description:
          'A lista de Lojas automáticas agora mostra 25 lojas por vez, com “Anterior” e “Próxima” no fim. O filtro escolhido continua valendo ao trocar de página, e as lojas ficam sempre na mesma ordem, sem pular de uma página para outra. Antes, a lista parava nas 300 lojas mais recentes; agora mostra todas.',
      },
      {
        kind: 'Novo',
        title: 'Lojas automáticas com aprovação do suporte',
        description:
          'Nova tela “Lojas automáticas” em Operação, para atendentes, supervisores e administradores. Ela mostra a situação da loja de cada cliente, com filtros (Para aprovar, Em andamento, Com problema, Publicadas). Cada loja mostra as quatro etapas, da conta criada até a publicação, e o que falta fazer. Depois que a cliente liga a Shopee, a plataforma monta a loja (marca e produtos com preço) e espera o suporte clicar em “Aprovar e publicar”. Antes de aprovar, dá para trocar o modelo da loja. O administrador pode ligar o piloto automático: aí as lojas vão para a Shopee sozinhas, sem esperar aprovação. Começa desligado. A autorização da Shopee continua sendo da cliente. A publicação real depende da integração com o SellBridge estar ligada.',
      },
      {
        kind: 'Novo',
        title: 'Tentar de novo as lojas que não publicaram',
        description:
          'Na tela de uma loja que não publicou, o suporte vê o motivo e o que a Shopee respondeu para cada produto (Publicado, Não publicou, Sem estoque). O botão “Tentar de novo” monta os produtos com o catálogo atual e manda de novo só o que ainda não está na Shopee, sem criar anúncio repetido. Sem a conexão com o SellBridge ligada, a tela avisa que não dá para tentar agora.',
      },
      {
        kind: 'Melhoria',
        title: 'Minha jornada mais limpa',
        description:
          'A tela “Minha jornada” da nova área do SLL não mostra mais os cartões “Chegou seu primeiro pedido?” e “Depois do Passo 4”. Os 4 passos agora ocupam a largura toda. As aulas de envio continuam na Biblioteca e o Plano de vendas continua no menu.',
      },
      {
        kind: 'Melhoria',
        title: 'Ferramentas em 2 grupos',
        description:
          'A tela “Ferramentas” da nova área do SLL não mostra mais Fotógrafo Profissional, Anúncio Lucrativo, Artista de Loja e Mentora Pri. Ficaram 2 grupos: “Para fazer as contas”, com as calculadoras, e “Para baixar e consultar”, com o guia em PDF e a planilha em Excel.',
      },
      {
        kind: 'Melhoria',
        title: 'Aulas da jornada sem a Mentora Pri',
        description:
          'A lateral das aulas da “Minha jornada” não mostra mais a Mentora Pri, nem em “Travou em alguma coisa?” nem em “Para usar nesta aula”. Quem tiver problema com a aula continua vendo o link para falar com o suporte.',
      },
      {
        kind: 'Melhoria',
        title: 'Mentora Pri fora de toda a área da aluna',
        description:
          'A Mentora Pri não aparece mais para as alunas: saiu dos atalhos do painel do SLL, de Recursos, das aulas da área atual e da nova, e o banner “Mentora 24 horas” saiu do carrossel. O endereço da página dela passa a mostrar “página não encontrada”. Os atalhos do painel ficaram em 3: Calcular preço, Simular desconto e Materiais. O cadastro continua no admin, mas publicar a Mentora Pri ou o banner não os mostra para as alunas.',
      },
    ],
  },
  {
    date: '2026-12-15',
    changes: [
      {
        kind: 'Correção',
        title: 'Links e materiais nas aulas da jornada',
        description:
          'As aulas da “Minha jornada” mostram os links, arquivos e imagens cadastrados no admin, no cartão “Materiais da aula”. Antes, só o vídeo e o texto apareciam. A aula “Credenciamento na Shopee + vinculação Escala Shop” ganhou o link para abrir o site da Shopee. O link entra no ar com a próxima atualização da plataforma.',
      },
      {
        kind: 'Novo',
        title: 'Nova área do SLL em prévia',
        description:
          'A área do SLL ganhou um novo caminho: “Minha jornada” com a loja no ar em 4 passos, Plano de vendas, Mentalidade Soberana, Biblioteca com busca, Cursos complementares e Ferramentas separadas pelo que você quer fazer. Todas as aulas ficam abertas. “Marcar como concluída e seguir” sempre abre a próxima aula da jornada, e Ferramentas mostra só o que está publicado. Por enquanto, só administradores e os e-mails liberados para revisão veem a área nova. As alunas continuam na área atual até a aprovação.',
      },
      {
        kind: 'Correção',
        title: 'Custos e taxas na calculadora da Shopee',
        description:
          'O cálculo detalhado aproveita o custo do produto e a conta que você escolheu. Se ainda não souber a faixa de pedidos, confirme a opção antes de calcular. Ao escolher “Calcular outro produto”, os custos e resultados anteriores são apagados nas duas seções.',
      },
      {
        kind: 'Correção',
        title: 'Iniciais no perfil',
        description:
          'Quando o nome começa com um emoji ou uma letra com acento, o perfil mostra a inicial inteira, inclusive ao abrir a página de novo.',
      },
      {
        kind: 'Correção',
        title: 'Navegação nos formulários e nos cursos',
        description:
          'Quando faltam várias escolhas em um formulário, o foco vai para a primeira. No painel, o leitor de tela anuncia os botões de ordenar e destacar cursos com o mesmo texto que aparece na tela.',
      },
      {
        kind: 'Correção',
        title: 'Só o dono da plataforma muda contas da equipe',
        description:
          'Após a atualização, um administrador comum não consegue mais trocar o e-mail ou a função de outra pessoa da equipe, desbloquear alguém da equipe, nem criar uma conta já como admin. Só os donos da plataforma fazem isso, e a conta de um dono só é mudada por ele mesmo. Cada pessoa continua salvando a própria conta. Para conter uma conta invadida, qualquer administrador pode bloquear alguém da equipe ou encerrar as sessões dele, menos as de um dono. Ao trocar o e-mail de alguém da equipe, o novo e-mail precisa ser confirmado. Essas mudanças ficam registradas no histórico da equipe. Contas de alunas continuam com os administradores.',
      },
      {
        kind: 'Correção',
        title: 'Textos do SLL sem promessa de prazo ou de ganho',
        description:
          'Após a atualização, a área do SLL deixa de prometer a loja “no ar em 7 dias”, “em 10 minutos” ou “vendendo”, e o vídeo da Pri passa a se chamar “Como a Pri começou: do CLT à própria loja”, sem o valor de faturamento. Títulos editados no painel continuam como estão. A Mentora Pri aparece como assistente de IA no ChatGPT, e os caminhos de navegação da área nova mostram só o nome da tela.',
      },
      {
        kind: 'Correção',
        title: 'Avisos da Loja Pronta sem contato que não acontece',
        description:
          'Após a atualização, quando a conta precisar de conferência ou a publicação falhar, a tela pede para abrir um chamado em “Falar com o suporte”, em vez de dizer que o suporte vai entrar em contato. O cartão da Loja Pronta no menu e a oferta dentro do SLL descrevem a jornada atual, em que a plataforma cria a marca e guia cada passo.',
      },
      {
        kind: 'Melhoria',
        title: 'Anúncios para comparar ficam prontos mais rápido',
        description:
          'Após a atualização, ao criar anúncios para comparar, a plataforma confere até cinco produtos da Shopee ao mesmo tempo, em vez de um por vez. Com muitos produtos, o envio termina bem antes. Se um preço tiver mudado, nada é gravado e o aviso pede para conferir de novo.',
      },
      {
        kind: 'Melhoria',
        title: 'Cartão da Loja Pronta no menu segue a loja automática',
        description:
          'Após a atualização, quem está no caminho automático da Loja Pronta vê no menu o passo real da loja (ligar a Shopee, montando, no ar ou com problema), o mesmo de “Minha loja”, em vez das fases antigas.',
      },
      {
        kind: 'Correção',
        title: 'Textos sem prazo nem promessa que a plataforma não garante',
        description:
          'Após a atualização, “Minha loja” não diz mais que algo “leva só alguns minutos” e avisa que as vendas não chegam na hora. O e-mail de primeira senha diz o que a aluna encontra ao entrar. A dica de avaliações do Plano de vendas não sugere mais desconto em troca de avaliação, o que a Shopee proíbe. A comunidade lembra que só você e a equipe veem o que você publica. As boas-vindas da Loja Pronta e a oferta dentro do SLL também foram ajustadas.',
      },
      {
        kind: 'Correção',
        title: 'Preço apagado e período de comparação',
        description:
          'Após a atualização, se a aluna apagar o preço ao publicar um produto recuperado e voltar à tela, o campo continua vazio em vez de mostrar o preço antigo. Em “Comparar categorias”, um resultado sem período não mostra mais “Invalid Date”.',
      },
      {
        kind: 'Melhoria',
        title: 'Mais proteção e estabilidade',
        description:
          'Após a atualização, o site só roda scripts do próprio endereço. Consultas presas ao banco são encerradas depois de 2 minutos, e o processo de tarefas em segundo plano fecha a conexão com o banco direito ao reiniciar. No painel, um envio de vídeo ou imagem que trava por mais de 10 minutos para e mostra “O envio demorou demais. Confira a internet e tente de novo.”, em vez de deixar o botão ocupado para sempre.',
      },
    ],
  },
  {
    date: '2026-12-12',
    changes: [
      {
        kind: 'Correção',
        title: 'Leitura das Métricas do SLL no celular e no computador',
        description:
          'Os totais ficam alinhados mesmo com letras maiores. No celular, as datas da tabela ficam inteiras e as barras de comparação usam toda a largura do cartão. No computador, o link da aluna não cobre mais o nome do produto.',
      },
      {
        kind: 'Melhoria',
        title: 'Resumo das vendas e dos reembolsos do SLL',
        description:
          'O resumo mostra as vendas, os reembolsos confirmados e a taxa do período. Você pode comparar os números por dia no mesmo gráfico. A atividade de quem comprou aparece à parte, com cada pessoa contada uma vez.',
      },
      {
        kind: 'Melhoria',
        title: 'Conferência dos produtos da Hotmart',
        description:
          'Em Métricas do SLL, escolha as datas e confira o nome, o ID, a área liberada, as vendas e os reembolsos de cada produto. A lista também mostra produtos sem vínculo, cadastros sem avisos e aprovações sem compra registrada. A configuração de acesso continua igual.',
      },
      {
        kind: 'Correção',
        title: 'Reembolsos separados por produto e pela data da compra',
        description:
          'Avisos de outro produto com a mesma transação ficam fora da conta. Reembolsos sem data de compra válida aparecem separados. O gráfico diário também aparece quando só há reembolsos de vendas antigas.',
      },
      {
        kind: 'Melhoria',
        title: 'Reembolsos confirmados por dia',
        description:
          'O gráfico diário considera a data de confirmação da devolução ou da contestação. Assim você pode ver quantas vieram de compras anteriores ao período.',
      },
      {
        kind: 'Melhoria',
        title: 'Reembolsos em tabela nas Métricas do SLL',
        description:
          'Em "Métricas do SLL", a parte "Cada reembolso" virou uma tabela: uma linha por pessoa, com compra, reembolso, aulas, plano inicial, último lugar, pedido de ajuda e transação lado a lado. As aulas que a pessoa abriu aparecem em "Ver aulas", dentro da linha. No celular, continua a lista de antes.',
      },
      {
        kind: 'Correção',
        title: 'SellBridge: aviso de conta ligada voltou a ser aceito',
        description:
          'Quando a aluna já tinha conta no SellBridge, o aviso "conta ligada" chegava sem o número da organização e a plataforma recusava, fazendo o SellBridge reenviar sem parar. Agora o aviso é aceito, e o número da organização é guardado quando chega a confirmação da dona da conta. Se o aviso de conta ligada chegar atrasado, depois da confirmação, ele não apaga mais o que já foi confirmado.',
      },
      {
        kind: 'Novo',
        title: 'Métricas do SLL no painel',
        description:
          'Em “Métricas do SLL”, você pode comparar os acessos e as aulas de quem teve reembolso confirmado e de quem ainda não teve. A lista de confirmações também mostra a transação, as aulas e os pedidos de ajuda.',
      },
      {
        kind: 'Correção',
        title: 'Pedidos em aberto na taxa do Sistema Loja Lucrativa',
        description:
          'A taxa considera as compras do período nos canais principal e comercial. Pedidos em aberto, devoluções e contestações aparecem separados. Cada compra conta uma vez. O histórico depende dos avisos recebidos da Hotmart. A correção não altera o acesso das alunas.',
      },
      {
        kind: 'Melhoria',
        title: 'Motivo certo quando a Shopee recusa ligar a loja',
        description:
          'Quando a Shopee recusar a loja porque a aluna ainda não terminou o cadastro de vendedor, ela verá "A Shopee ainda não liberou sua loja" com o que fazer. Se a loja estiver bloqueada pela Shopee, verá que precisa usar outra loja. A linha em "Erros" também mostra esses dois motivos em português. Só passa a aparecer quando o SellBridge começar a mandar esses motivos; até lá continua a mensagem geral.',
      },
      {
        kind: 'Correção',
        title: 'Retomada da montagem da loja',
        description:
          'Se a conexão cair depois do envio, a plataforma usa o mesmo pedido ao tentar de novo. Ao parar, a rotina termina o envio em andamento antes de fechar.',
      },
      {
        kind: 'Correção',
        title: 'Recompras e confirmação da conta',
        description:
          'Ao comprar de novo depois de um reembolso, a aluna segue com os dados da compra válida. Uma resposta atrasada deixa a confirmação da titular intacta. A atualização da fila depende da migração do banco.',
      },
      {
        kind: 'Correção',
        title: 'Ligação da loja com a Shopee',
        description:
          'A aluna pode abrir a autorização e conferir a ligação mesmo com o JavaScript desligado. Se a resposta demorar, o botão de conferência aparece após um minuto.',
      },
      {
        kind: 'Correção',
        title: 'Fotos da comunidade',
        description:
          'Se a confirmação de uma publicação falhar, a plataforma confere o que ficou salvo antes de apagar a foto. Reenviar a mesma publicação mantém a foto original.',
      },
      {
        kind: 'Correção',
        title: 'Visitas simultâneas às contas',
        description:
          'A verificação do prazo da mentoria usa a mesma conexão da visita. Assim, vários administradores podem entrar ao mesmo tempo sem travar essa consulta.',
      },
      {
        kind: 'Correção',
        title: 'Fila de criação de logos',
        description:
          'Cada marca fica reservada durante a criação do logo. As marcas que aguardam nova tentativa deixam a fila avançar. Essa mudança depende da migração do banco.',
      },
      {
        kind: 'Correção',
        title: 'Atividade nas Métricas do SLL',
        description:
          'Quem assistiu a uma aula sem registro da página aparece em “Página não registrada”. O detalhe do reembolso mostra os segundos assistidos quando o tempo é menor que um minuto.',
      },
      {
        kind: 'Correção',
        title: 'Acompanhamento da criação do logo',
        description:
          'A aluna vê se o logo está na fila, em criação ou aguardando nova tentativa. Se as tentativas acabarem, a página para de atualizar e mostra como pedir ajuda. Essa mudança depende da migração do banco.',
      },
      {
        kind: 'Correção',
        title: 'Revisão de produtos da loja anterior',
        description:
          'Se o preço estiver incorreto, a página mostra como corrigir e mantém o nome e a descrição digitados. Uma seta indica onde abrir as descrições, as variações e a opção de montar outra loja.',
      },
      {
        kind: 'Correção',
        title: 'Edição do nome no perfil',
        description:
          'Se a conexão falhar ao salvar, o nome continua no campo para você tentar de novo.',
      },
      {
        kind: 'Melhoria',
        title: 'Calculadora e navegação nas ferramentas do SLL',
        description:
          'A calculadora explica quando o percentual se aplica ao custo e quando se aplica ao preço de venda. A volta das ferramentas leva ao painel do curso ou à mentoria, conforme o acesso e o caminho usado.',
      },
      {
        kind: 'Correção',
        title: 'Leitura dos campos e navegação por teclado',
        description:
          'Os rótulos dos campos continuam legíveis depois do preenchimento. Ao usar Tab, fica mais fácil ver qual link ou filtro está selecionado.',
      },
    ],
  },
  {
    date: '2026-12-11',
    changes: [
      {
        kind: 'Novo',
        title: 'Gravação da Mentoria de 09/12',
        description:
          'Após a atualização, a gravação da live de 09/12 da Mentoria C/ Zé Mauro aparecerá junto das outras gravações. As gravações que o admin já removeu ou editou continuam como estão.',
      },
      {
        kind: 'Melhoria',
        title: 'Avisos recusados do SellBridge mostram o que veio errado',
        description:
          'Quando o SellBridge manda um aviso fora do combinado, a linha em "Erros" agora mostra o tipo do aviso e os campos que não bateram, por exemplo "invalid_event:store.connected:data.shopUrl", e a aluna quando dá pra identificar. Os valores do aviso não são gravados. Assim dá pra saber o que mudou no SellBridge sem adivinhar.',
      },
      {
        kind: 'Melhoria',
        title: 'A aluna não escolhe mais o tipo de loja',
        description:
          'Em "Minha loja", a tela "Que tipo de loja você quer?" saiu. Depois de aceitar os termos, a aluna vai direto para ligar a Shopee, e o caminho passa a ter 2 etapas. Na hora de montar a loja, a plataforma sorteia sozinha um dos modelos de loja completos (com fornecedor e produtos) criados no painel. Quem já tinha escolhido um tipo continua com um modelo desse tipo, enquanto existir. Se ainda não houver nenhum modelo completo, a loja fica em "Estamos montando sua loja" e a montagem começa sozinha quando o primeiro modelo ficar pronto.',
      },
      {
        kind: 'Correção',
        title: 'Todas as alunas da Loja Pronta vão para a loja automática',
        description:
          'Quem comprou antes da loja automática, ou recebeu acesso pelo painel, caía na tela antiga e tinha que escolher fornecedor e marcar produtos. Agora, ao abrir a Loja Pronta, a conta de vendas dela é criada sozinha e ela vai para "Minha loja", onde a plataforma escolhe o fornecedor e os produtos. Os endereços antigos (fornecedores, produtos, conexão da Shopee e conversa) também levam para lá. Quem já fez a conversa tem a loja montada com o próprio nome e texto da marca. Tudo isso só vale com a loja automática ligada no servidor; tamanhos e cores que o fornecedor cadastrou como produtos separados ainda não viram um anúncio só.',
      },
      {
        kind: 'Melhoria',
        title: 'Modelos de loja com até 20 produtos e variações juntas',
        description:
          'Em "Modelos de loja", cada modelo agora aceita até 20 produtos (antes eram 5). Na escolha dos produtos, as cores e tamanhos que o fornecedor cadastrou separados, como "Chinelo - Azul 36" e "Chinelo - Azul 37", aparecem num cartão só. Toque no cartão para abrir e marcar as cores e os tamanhos. Cada cor e tamanho marcado conta como 1 dos 20 e continua virando um anúncio separado na Shopee. A lista mostra 100 itens por página, e um produto dividido entre duas páginas aparece inteiro na primeira.',
      },
      {
        kind: 'Melhoria',
        title: 'Movimentos mais leves e no lugar certo',
        description:
          'As setinhas das listas não andam mais ao passar o mouse, e as barras de progresso respondem mais rápido. A janela de confirmação do painel e o quadro "Montando sua loja" agora entram e saem suavemente, o ícone de "Sua loja está no ar" aparece com um destaque leve e o botão "Copiar" mostra o check crescendo. Ao reordenar no painel, a linha arrastada acompanha o mouse sem atraso. Com "Reduzir animações" ligado, tudo isso só esmaece ou troca na hora.',
      },
    ],
  },
  {
    date: '2026-12-10',
    changes: [
      {
        kind: 'Novo',
        title: 'Botão para zerar o progresso de uma aluna',
        description:
          'Na página da conta de uma aluna, o novo cartão "Progresso" tem o botão "Zerar progresso". Ele apaga a montagem da loja (marca, logo, banners e configuração da SellBridge) e as aulas concluídas, e a aluna começa do início ao entrar. Antes de apagar, o painel pede confirmação. Não dá para desfazer. A conta, a senha, as compras, os acessos e o que já foi publicado na Shopee continuam.',
      },
      {
        kind: 'Correção',
        title: 'Contagem das perguntas fica igual do começo ao fim',
        description:
          'Quem já vende na Shopee via "Pergunta 1 de 5" e, depois de escolher a Shopee, "Pergunta 2 de 6". Agora a pergunta do nome da loja conta como parte da primeira, e a conversa mostra "de 5" o tempo todo, pra todas.',
      },
      {
        kind: 'Melhoria',
        title: 'Marca da loja pronta sozinha',
        description:
          'Ao enviar a conversa inicial, a marca sai pronta: o nome e o texto da loja são criados na hora com as respostas, e a IA desenha o logo logo depois, sem a aluna esperar numa tela. A aluna não escolhe, não confirma e não muda nada: a página "Sua marca" só mostra o nome, o logo e o texto, e a loja já segue para a Shopee. Quem já tem loja na Shopee responde o nome dela na conversa, e a marca usa esse nome. Marcas que estavam pela metade são completadas sozinhas, mantendo o que já tinha sido escolhido. O logo depende do serviço de imagens da OpenAI configurado no servidor.',
      },
      {
        kind: 'Melhoria',
        title: 'Logo da loja criado sozinho, sem perguntas',
        description:
          'Ao abrir o passo do logo, a IA já cria o logo com o que a aluna contou na conversa (cor, estilo, o que vende e o que quer passar). Saíram as seis perguntas (tipo, desenho, cores, letras, fundo e estilo), os ajustes de um toque e o microfone. A aluna vê como o logo fica na loja e toca em "Continuar". Se mudar o nome da loja, um logo novo com o nome novo é criado sozinho. Quem já tem logo ainda pode enviar a imagem dele.',
      },
      {
        kind: 'Correção',
        title: 'Retomada da montagem automática (em teste)',
        description:
          'Quando a integração for ativada, a plataforma vai guardar os dados necessários junto com a compra e retomar a montagem se o envio à SellBridge for interrompido. Se precisar tentar aceitar os termos de novo, a primeira autorização registrada continua valendo.',
      },
      {
        kind: 'Novo',
        title: 'Loja montada e publicada sozinha (em teste)',
        description:
          'Quem compra a Loja Pronta passa a ter a conta de vendas criada no SellBridge logo após a compra. Na página "Minha loja", a aluna aceita os termos, autoriza a montagem, escolhe o tipo de loja e liga a conta da Shopee; a plataforma sorteia um modelo desse tipo e publica os produtos sozinha. Um quadro no canto da tela mostra quantos produtos já foram publicados, e no fim aparece "Sua loja está no ar" com o botão "Abrir minhas vendas". Fica desligado até a integração com o SellBridge ser ativada e testada numa loja real da Shopee; compras antigas continuam no caminho atual.',
      },
      {
        kind: 'Novo',
        title: 'Quem já tinha conta no SellBridge confirma que é a dona (em teste)',
        description:
          'Quando a compra é ligada a uma conta do SellBridge que já existia, a página "Minha loja" pede que a aluna entre uma vez no SellBridge com a senha de lá antes dos termos. Depois que ela entra, a montagem segue normalmente. Quem é aluna nova não vê esse passo. Também fica desligado até a integração com o SellBridge ser ativada.',
      },
      {
        kind: 'Melhoria',
        title: 'Falhas da loja automática aparecem em Erros',
        description:
          'Quando a loja automática falha (conta no SellBridge, aceite dos termos, ligação com a Shopee, montagem ou aviso assinado que não pôde ser processado), a página Erros do painel mostra o que aconteceu em palavras simples, o motivo e o e-mail da aluna, quando disponível. A mesma falha da mesma aluna aparece uma vez só, com quantas vezes aconteceu.',
      },
    ],
  },
  {
    date: '2026-12-09',
    changes: [
      {
        kind: 'Novo',
        title: 'Modelos de loja no painel',
        description:
          'Em Operação > Modelos de loja, a equipe de entregas guarda lojas prontas por nicho: nome, texto da loja, estilo e cor do logo e até cinco produtos escolhidos direto na SellBridge, entre os mesmos fornecedores que as alunas veem. Cada modelo abre como um resumo com botões para copiar o nome e o texto da loja, e a escolha de produtos mostra quantos faltam e salva ao trocar de página. Os modelos servem de base na hora de montar uma entrega e não aparecem para as alunas.',
      },
      {
        kind: 'Correção',
        title: 'Lista de fornecedores voltou a abrir',
        description:
          'Após a atualização, a lista de fornecedores da Loja Pronta e do SLL deixa de mostrar "Não foi possível consultar o SellBridge agora". Um fornecedor novo com milhares de produtos ainda em rascunho fazia a plataforma gastar todas as consultas permitidas ao SellBridge. Agora ela confere antes se o fornecedor tem produtos aprovados e para a busca mais cedo.',
      },
      {
        kind: 'Novo',
        title: 'Preparar cinco anúncios e a marca para a Shopee',
        description:
          'Quando a integração com a SellBridge for ativada, a aluna poderá revisar os textos e preços de cinco produtos, escolher a loja conectada e acompanhar o envio após aprovar os anúncios e a marca.',
      },
    ],
  },
  {
    date: '2026-12-07',
    changes: [
      {
        kind: 'Correção',
        title: 'Confirmação de email com um clique',
        description:
          'Após a atualização, o link do email de confirmação abre uma tela com o botão Confirmar email. A confirmação só acontece quando a aluna clica. Antes, a pré-visualização de links de alguns aplicativos de email podia gastar o link sozinha, e a aluna recebia aviso de link inválido.',
      },
      {
        kind: 'Correção',
        title: 'Links de troca de senha mais seguros',
        description:
          'Após a atualização, os links de troca de senha e de primeiro acesso ficam guardados de forma protegida, e abrir o link não gasta mais o pedido: ele só é usado ao salvar a senha nova. Os emails de troca de senha e de confirmação entram numa fila e são reenviados sozinhos se o envio falhar. Trocar a senha pelo link também encerra as outras sessões da conta.',
      },
      {
        kind: 'Correção',
        title: 'Avisos da Hotmart',
        description:
          'Após a atualização, cada aviso da Hotmart é processado uma vez só, mesmo se chegar repetido ao mesmo tempo. Avisos grandes demais ou com token inválido são recusados. Um reembolso que chegou antes da compra ser registrada é aplicado quando a compra aparece, e o resumo do painel conta só as compras que liberam acesso, incluindo a mentoria.',
      },
      {
        kind: 'Correção',
        title: 'Visitas da equipe à conta da aluna',
        description:
          'Após a atualização, entrar e sair da conta da aluna fica registrado junto com a própria ação, e visitas que acabam por tempo, por sair da conta ou por fechar o navegador também ficam registradas como encerradas.',
      },
      {
        kind: 'Correção',
        title: 'Entregas de loja feitas pela equipe',
        description:
          'Após a atualização, só quem assumiu a entrega vê o acesso da aluna à Shopee, e cada vez que esse acesso é aberto fica registrado. A lista de entregas mostra Aguardando atendente para as entregas que ninguém assumiu.',
      },
      {
        kind: 'Correção',
        title: 'Conferência de acesso nas ações do painel',
        description:
          'Após a atualização, as ações de administração (contas, acessos manuais, contatos, importações e exportações) conferem de novo se quem clicou ainda é administrador no momento de salvar. As listas de contas, acessos, contatos e pendências da Hotmart mostram páginas e totais do mesmo instante.',
      },
      {
        kind: 'Correção',
        title: 'Vídeos, materiais e imagens',
        description:
          'Após a atualização, vídeos, materiais e imagens privadas conferem o acesso da aluna a cada abertura e não ficam guardados no aparelho. Arquivos que demoram demais para chegar do armazenamento são interrompidos em vez de travar a página.',
      },
      {
        kind: 'Correção',
        title: 'Progresso das aulas',
        description:
          'Após a atualização, marcar aula como vista, concluída ou desfeita em várias abas ao mesmo tempo não deixa mais o progresso inconsistente. A escolha manual do curso (Pri ou Zé) só vale enquanto o acesso manual ao SLL estiver em vigor.',
      },
      {
        kind: 'Correção',
        title: 'Conexão com a Shopee e com o Bling',
        description:
          'Após a atualização, um retorno antigo da autorização da Shopee ou do Bling é recusado antes de salvar. A conexão confere de novo a conta e a sessão de quem iniciou, e a renovação do acesso ao Bling não é enviada duas vezes.',
      },
      {
        kind: 'Melhoria',
        title: 'Limites de tentativas',
        description:
          'Após a atualização, os limites de tentativas (entrar, pedir troca de senha, WhatsApp do suporte) valem para todos os servidores ao mesmo tempo e tratam endereços IPv6 da mesma rede como um só.',
      },
      {
        kind: 'Correção',
        title: 'Internet caiu ao concluir uma ação do plano',
        description:
          'Após a atualização, se a internet cair quando a aluna marcar ou desmarcar uma ação do plano de 7 dias, a página continua aberta e aparece um aviso pedindo para conferir a internet e tentar de novo, em vez da tela de erro. As telas de acesso também passam a mostrar esse aviso todo em português.',
      },
      {
        kind: 'Correção',
        title: 'Entrar na SellBridge depois de várias tentativas',
        description:
          'Após a atualização, quem clicar em Acessar SellBridge muitas vezes seguidas volta para o painel da Loja Pronta com um aviso para esperar um minuto, em vez de a SellBridge dizer que o plano não está incluído. Entrar pelo benefício e enviar a seleção de produtos passam a ter limites separados. O envio da seleção para a SellBridge continua em breve, até a chave da SellBridge ter a permissão de criar links.',
      },
      {
        kind: 'Novo',
        title: 'Erros no painel',
        description:
          'Após a atualização, o painel terá a seção Erros. Ela mostra os erros que acontecerem no servidor e nas telas, agrupados, com quantas vezes cada um aconteceu, a página e os detalhes técnicos. Dá para marcar um erro como resolvido; se ele voltar, reabre sozinho. Os erros que aconteceram antes da atualização não aparecem.',
      },
      {
        kind: 'Correção',
        title: 'Conexão da loja para quem comprou pelo Zé',
        description:
          'Após a atualização, quem comprou o curso pelo Zé Mauro verá Minha loja na Shopee no menu do curso e poderá conectar a própria loja. Antes, essas alunas eram levadas de volta ao curso e não tinham como vincular a loja. A conexão segue as mesmas regras de liberação da Shopee das outras alunas.',
      },
      {
        kind: 'Correção',
        title: 'Conexão com a Shopee mais estável',
        description:
          'Após a atualização, uma falha rápida da Shopee ao renovar o acesso não desconecta mais a loja: a plataforma tenta de novo depois. A loja só pede nova conexão quando a própria Shopee recusa. Quando a Shopee pedir para esperar, a leitura dos dados da loja é repetida sozinha, até três vezes; o envio de produtos nunca é repetido. O acesso passa a ser renovado 10 minutos antes de vencer, e várias abas abertas durante uma publicação não travam mais o site para as outras alunas.',
      },
      {
        kind: 'Melhoria',
        title: 'Aviso quando a Shopee recusa a conexão',
        description:
          'Após a atualização, se a aluna remover a plataforma na Central do Vendedor ou a autorização da Shopee vencer, a loja aparece como não conectada e mostra o botão para conectar de novo. Antes, ela continuava como conectada e as tarefas falhavam sem aviso.',
      },
      {
        kind: 'Correção',
        title: 'Entrar como aluna não avança a loja dela',
        description:
          'Após a atualização, durante Entrar como aluna, o botão Continuar para os produtos da tela da Shopee fica bloqueado, como já acontecia com conectar e desconectar. Assim, a equipe não muda a etapa da montagem da aluna.',
      },
      {
        kind: 'Melhoria',
        title: 'A loja continua conectada mesmo sem uso',
        description:
          'Após a atualização, a plataforma renova sozinha o acesso à loja na Shopee uma semana antes de ele vencer. Antes, quem passava 30 dias sem usar a loja aqui perdia a conexão e precisava conectar de novo. A renovação só acontece com a conexão com a Shopee ligada.',
      },
    ],
  },
  {
    date: '2026-12-04',
    changes: [
      {
        kind: 'Novo',
        title: 'Gravação da Mentoria de 02/12',
        description:
          'Após a atualização, a gravação da live de 02/12 da Mentoria C/ Zé Mauro aparecerá junto das outras gravações. As gravações que o admin já removeu ou editou continuam como estão.',
      },
    ],
  },
  {
    date: '2026-12-03',
    changes: [
      {
        kind: 'Correção',
        title: 'Ferramentas Automáticas para todo o SLL',
        description:
          'Após a atualização, toda aluna do SLL verá Ferramentas Automáticas no menu e poderá criar anúncios e fotos. Quem comprou só a Mentoria C/ Zé Mauro continua abrindo as ferramentas pela página da mentoria. As aulas e as lives da Mentoria seguem exclusivas de quem a comprou.',
      },
      {
        kind: 'Melhoria',
        title: 'Etapas 2 e 3 abertas desde o início',
        description:
          'Após a atualização, as três etapas do Método SLL ficarão abertas sem precisar concluir a etapa anterior. O progresso das aulas continua sendo salvo.',
      },
      {
        kind: 'Melhoria',
        title: 'Comece aqui no topo do menu',
        description:
          'Após a atualização, Comece aqui será o primeiro item do menu do SLL. Meu plano só aparecerá no menu depois que a aluna pedir o plano na Etapa 2.',
      },
      {
        kind: 'Novo',
        title: 'Fotos nas publicações da comunidade',
        description:
          'Após a atualização, a aluna poderá anexar uma foto (JPG, PNG ou WebP) a cada publicação, como um print de venda ou a foto de um depoimento. A foto aparece no cartão, só para ela e para a equipe, e sai junto quando a publicação é removida.',
      },
    ],
  },
  {
    date: '2026-12-02',
    changes: [
      {
        kind: 'Correção',
        title: 'Liberação da Mentoria do Zé Mauro pela Hotmart',
        description:
          'Após a atualização, compras válidas da mentoria principal e da mentoria comercial da Pri liberarão a Mentoria C/ Zé Mauro. O produto da conta do Thiago foi preparado para liberar a mesma mentoria assim que a Hotmart enviar os avisos de compra.',
      },
      {
        kind: 'Melhoria',
        title: 'Comunidade com visual mais profissional',
        description:
          'Após a atualização, as publicações mostram há quanto tempo foram feitas, as curtidas e os comentários aparecem nos próprios botões e as respostas da equipe ganham a etiqueta Equipe e um balão roxo. A aluna vê a própria foto de perfil nas publicações e no campo de escrever.',
      },
      {
        kind: 'Novo',
        title: 'Acesso temporário para validação da mentoria',
        description:
          'Após a atualização, uma conta de teste poderá abrir as aulas e as gravações da Mentoria C/ Zé Mauro por 14 dias para a validação na Hotmart.',
      },
      {
        kind: 'Melhoria',
        title: 'Player na área de membros do Zé Mauro',
        description:
          'Após a atualização, as aulas gravadas e as gravações das lives da mentoria abrirão dentro da plataforma. As aulas do curso do Zé seguem o mesmo formato das aulas da Pri, com o título abaixo do player, a lista de aulas ao lado e os materiais na própria aula.',
      },
      {
        kind: 'Correção',
        title: 'A lista da mentoria começa na Aula 1',
        description:
          'Após a atualização, a mentoria do Zé Mauro começa na Aula 1 – Introdução. A entrada de boas-vindas sai da lista de aulas e do painel administrativo.',
      },
      {
        kind: 'Correção',
        title: 'Recursos exclusivos da mentoria',
        description:
          'Após a atualização, quem tem uma compra ativa da Mentoria C/ Zé Mauro poderá abrir as calculadoras, os assistentes, os fornecedores e os materiais pela página da mentoria. Na tela de Recursos, a lista de plataformas mostra apenas a Shopee.',
      },
      {
        kind: 'Correção',
        title: 'Atalhos para TikTok Shop e Mercado Livre',
        description:
          'Após a atualização, quem tem acesso aos cursos da Pri e do Zé Mauro poderá abrir as aulas de TikTok Shop e Mercado Livre pela tela de Cursos complementares.',
      },
      {
        kind: 'Melhoria',
        title: 'Aulas por plataforma em Cursos complementares',
        description:
          'Após a atualização, tocar em TikTok Shop ou Mercado Livre mostra os módulos e as aulas na própria tela de Cursos complementares. Ao sair de uma aula, o botão Voltar às aulas abre a plataforma escolhida.',
      },
      {
        kind: 'Novo',
        title: 'Acompanhamento de e-mails no painel',
        description:
          'Após a atualização, administradores poderão acompanhar os e-mails enviados, entregues ou com problemas nos últimos 7 dias e consultar o destinatário e a situação de cada envio.',
      },
      {
        kind: 'Melhoria',
        title: 'Textos sobre o envio de e-mails',
        description:
          'Após a atualização, o painel de e-mails terá avisos mais diretos. A política de privacidade explica como seu endereço é usado para enviar mensagens da conta.',
      },
      {
        kind: 'Correção',
        title: 'Só e-mails da Escala Shop no painel',
        description:
          'Após a atualização, os totais e o histórico do painel mostrarão apenas os envios da Escala Shop.',
      },
      {
        kind: 'Melhoria',
        title: 'Histórico de e-mails em destaque',
        description:
          'Após a atualização, o painel de e-mails mostrará direto o histórico de envios, sem o resumo dos últimos 7 dias.',
      },
      {
        kind: 'Correção',
        title: 'Calculadora de preço como na aula da Pri',
        description:
          'Após a atualização, escolha CPF ou CNPJ, informe o custo do produto e ajuste o lucro. A calculadora mostra o preço de cadastro, o desconto em reais e quanto sobra na venda.',
      },
      {
        kind: 'Melhoria',
        title: 'Visual da calculadora de preço',
        description:
          'Após a atualização, a calculadora ficará com os cartões e os destaques da aula da Pri. A linha da promoção mostra quanto a cliente paga, e a explicação abaixo mostra o valor do desconto.',
      },
      {
        kind: 'Melhoria',
        title: 'Telas da aluna mais organizadas',
        description:
          'Após a atualização, em Minhas Lojas a loja ocupa a largura toda e Adicionar loja vira uma linha discreta. No Método SLL, só a etapa atual tem o botão roxo cheio. No painel da Loja Pronta, Fornecedores fica num cartão Mais para sua loja. Cursos complementares não repete o curso em destaque na lista.',
      },
      {
        kind: 'Correção',
        title: 'Ajustes de layout no celular e na Comunidade',
        description:
          'Após a atualização, o link Esqueceu a senha não passa mais da borda do formulário no celular. Ao abrir Comunidades, a marca e o menu lateral não mudam de lugar. O avatar do campo de escrever mostra as mesmas iniciais do topo. Os prazos dos fornecedores aparecem alinhados.',
      },
      {
        kind: 'Melhoria',
        title: 'Ícones diferentes em cada item do menu',
        description:
          'Após a atualização, cada item dos menus tem um ícone próprio. No menu do SLL, Loja Pronta usa uma sacola e Minhas Lojas continua com a loja. No painel administrativo, Visão geral, Contas, Compras da Hotmart, Cursos, Especialistas e vídeos e Conexão Bling deixam de repetir o ícone do grupo ou de outro item.',
      },
      {
        kind: 'Correção',
        title: 'Telas do painel e da mentoria mais claras',
        description:
          'Após a atualização, os resultados do SellBridge no painel administrativo aparecem em português (tipo de conta, plano e situação da assinatura). Em Textos das páginas, os títulos dos grupos ficam do mesmo tamanho dos outros resumos. Na conta da aluna, os botões Desativar senha atual e Sair de todos os aparelhos cabem em uma linha. Quem abre a Mentoria sem ter comprado vê o motivo e um botão para o Método SLL.',
      },
    ],
  },
  {
    date: '2026-12-01',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Menu lateral mais largo no SLL e no curso do Zé',
        description:
          'Após a atualização, o menu lateral do SLL e do curso do Zé Mauro ficará um pouco mais largo no computador. Os nomes longos dos módulos e das seções quebram menos linhas. No celular nada muda.',
      },
      {
        kind: 'Novo',
        title: 'Cursos de TikTok Shop e Mercado Livre no curso do Zé',
        description:
          'Após a atualização, o Curso Zé Mauro terá duas partes novas: Curso TikTok Shop (5 módulos) e Curso Mercado Livre (1 módulo). As aulas sem vídeo aparecem como “em breve” e não contam no progresso. A primeira aula do TikTok Shop traz os links de Upseller, cadastro de vendedor, certificado digital e MEI.',
      },
      {
        kind: 'Novo',
        title: 'Aulas, materiais e gravações da mentoria',
        description:
          'Após a atualização, a Mentoria C/ Zé Mauro terá as aulas 1 a 6 com vídeo e, embaixo de cada aula, os materiais (extensões, planilha, lista de fornecedores e WhatsApp do suporte). As gravações das mentorias de 11/11, 18/11 e 25/11 entram em “Gravações das lives”, mostrando só o dia. Uma aula que o admin já editou não é trocada.',
      },
      {
        kind: 'Melhoria',
        title: 'Materiais e gravação do Panda no admin da mentoria',
        description:
          'Em Mentoria, cada aula ganhou o campo “Materiais da aula”, com um material por linha no formato “Nome: link ou texto”. A gravação de uma live agora aceita link do YouTube ou do Panda.',
      },
      {
        kind: 'Melhoria',
        title: 'Comunidades privada para cada aluna',
        description:
          'Após a atualização, cada aluna verá em Comunidades só o que ela mesma publicou, com as respostas da equipe. As publicações das outras alunas deixam de aparecer. Os administradores continuam vendo todas as publicações e podem curtir e responder.',
      },
      {
        kind: 'Melhoria',
        title: 'Comunidade dentro do curso',
        description:
          'Após a atualização, Comunidades abrirá dentro do SLL e do curso do Zé Mauro, com o mesmo menu lateral à esquerda. Curtir, comentar e remover mantêm você na mesma página. Quem entra pela Loja Pronta continua com o menu da Loja Pronta.',
      },
      {
        kind: 'Novo',
        title: 'Curtidas e comentários na comunidade',
        description:
          'Após a atualização, cada publicação de Comunidades terá os botões Curtir e Comentar, como nas comunidades de cursos. Os últimos comentários aparecem logo abaixo do texto, e os anteriores abrem em “Ver comentários anteriores”. Cada pessoa pode remover o que comentou.',
      },
      {
        kind: 'Melhoria',
        title: 'Seletor de áreas removido',
        description:
          'Após a atualização, o seletor “Loja Pronta | SLL” acima do conteúdo deixará de aparecer. Quem tem os dois acessos muda de área pelo menu lateral: no SLL, em “Outras áreas”; na Loja Pronta, pelo atalho do curso.',
      },
      {
        kind: 'Melhoria',
        title: 'Menu do SLL organizado em grupos',
        description:
          'Após a atualização, todos os atalhos do menu do SLL ficarão em grupos com título. Minha operação terá Painel, Minhas Lojas e Meu plano. Aprender terá o Método, as Ferramentas, os Cursos e o Comece aqui. Comunidade terá Comunidades e a mentoria. Os itens do vídeo de boas-vindas continuam no mesmo lugar.',
      },
      {
        kind: 'Melhoria',
        title: 'Etapas bloqueadas no menu do SLL',
        description:
          'Após a atualização, o menu do SLL mostrará um cadeado nas etapas que ainda não abriram, como no vídeo de boas-vindas. Ao passar o mouse, aparece qual etapa falta concluir. A etapa perde o cadeado e volta a abrir quando a anterior for concluída.',
      },
      {
        kind: 'Melhoria',
        title: 'Etapa e passo acima do título',
        description:
          'Após a atualização, a página da etapa mostrará “Etapa 1” acima do título, e a aula mostrará em qual passo você está, como “Passo 2 de 4”, igual ao vídeo de boas-vindas.',
      },
      {
        kind: 'Correção',
        title: 'Link de materiais na calculadora',
        description:
          'Após a atualização, o link “Guia e planilha de custos” só aparecerá na calculadora quando a página de materiais estiver publicada. Antes, ele podia levar a uma página não encontrada.',
      },
      {
        kind: 'Melhoria',
        title: 'Comunidades no menu lateral',
        description:
          'Após a atualização, Comunidades ficará no menu lateral. No celular, abra o menu de membros para encontrar o atalho. As publicações mostrarão o nome e a data juntos, e o campo para escrever ficará em destaque.',
      },
      {
        kind: 'Melhoria',
        title: 'Menus do SLL e do curso do Zé Mauro',
        description:
          'Após a atualização, Ferramentas Automáticas terá um atalho próprio no SLL, e Meu plano ficará destacado ao comparar categorias ou ajustar anúncios. No curso do Zé Mauro, o menu mostrará o módulo da aula aberta. No celular, os menus longos rolarão dentro do próprio cartão.',
      },
      {
        kind: 'Melhoria',
        title: 'Troca entre Loja Pronta e SLL',
        description:
          'Após a atualização, quem tem os dois acessos verá o mesmo seletor do vídeo acima do conteúdo. A opção destacada mostra onde você está. Toque na outra para mudar de área ou entrar direto no seu curso.',
      },
      {
        kind: 'Correção',
        title: 'Visual do SLL mais próximo das aulas da Pri',
        description:
          'Após a publicação, o painel, o método, as aulas, as lojas, os recursos e os cursos terão as cores e a disposição mostradas no vídeo de boas-vindas. O botão “Abrir passo” levará direto à aula, e a lista de aulas ficará ao lado do vídeo no computador.',
      },
      {
        kind: 'Correção',
        title: 'Botões das aulas e ferramentas do SLL',
        description:
          'Após a publicação, o Método mostrará os botões do plano e da biblioteca com o aviso do que falta para abrir cada etapa. O progresso ficará escrito na tela. A calculadora voltará a ter um atalho nas listas que ainda usam a configuração inicial. Os assistentes terão um link direto para o ChatGPT e outro para conversar no SLL. O menu de etapas funcionará sem JavaScript e o curso Shopee Ads Completo terá o nome do vídeo.',
      },
      {
        kind: 'Melhoria',
        title: 'Artes dos destaques do SLL mais visíveis',
        description:
          'Após a publicação, o texto dos banners ficará sobre uma faixa mais estreita no computador. Assim, a foto aparece ao lado do texto. No celular, as artes ficam acima do texto, com o botão roxo do SLL. Os controles de troca aparecem quando o navegador pode usá-los.',
      },
      {
        kind: 'Novo',
        title: 'Aba Comunidades',
        description:
          'Após a atualização, alunas da Loja Pronta e do SLL poderão escrever na comunidade e ver as publicações umas das outras. As novas publicações aparecem com a aba aberta. Cada aluna pode remover o que publicou. As remoções aparecem também enquanto alguém consulta publicações anteriores.',
      },
      {
        kind: 'Correção',
        title: 'Confirmação de remoção',
        description:
          'Após a atualização, você poderá fechar uma confirmação tocando de novo no botão que a abriu. Em navegadores com scripts desativados, o botão “Cancelar” fica oculto.',
      },
      {
        kind: 'Correção',
        title: 'Entrada pelo painel do SLL da Pri',
        description:
          'Após a atualização, quem tem o SLL da Pri como curso principal começará no painel mostrado no vídeo de boas-vindas. A marca Escala Shop volta a esse painel. Quem também tem Loja Pronta pode abrir a loja pelo seletor acima do painel.',
      },
      {
        kind: 'Correção',
        title: 'Prévia da mentoria para administradores',
        description:
          'Após a atualização, administradores poderão conferir as aulas, as lives e as gravações da mentoria na própria conta, sem precisar comprar. Ao usar “Entrar como aluna”, a página segue o acesso da aluna.',
      },
    ],
  },
  {
    date: '2026-11-30',
    changes: [
      {
        kind: 'Novo',
        title: 'SellBridge incluído na Loja Pronta',
        description:
          'Quando a integração for ativada, quem tem uma compra ativa da Loja Pronta poderá usar o plano Essencial do SellBridge sem cobrança extra. O atalho aparece no painel e nas aulas de orientação e fornecedores. Depois de vincular a conta uma vez, a aluna entra pelo atalho.',
      },
      {
        kind: 'Correção',
        title: 'Acesso ao SellBridge pelo link do email',
        description:
          'Quando a integração estiver ativa, o link do email leva ao login da Loja Pronta e continua para o SellBridge depois que a aluna entra.',
      },
      {
        kind: 'Correção',
        title: 'Cores e tamanhos contam como um produto',
        description:
          'Após a atualização da Loja Pronta e do SellBridge, a aluna poderá salvar até 25 produtos de um fornecedor. Cada modelo ocupa uma vaga. Quando a publicação estiver liberada no SellBridge, todas as cores e tamanhos do modelo sairão em um único anúncio na Shopee.',
      },
    ],
  },
  {
    date: '2026-11-26',
    changes: [
      {
        kind: 'Correção',
        title: 'Restauração de conteúdo arquivado',
        description:
          'Após a publicação, o painel informa quando é preciso restaurar a trilha, a etapa ou o módulo de origem antes de restaurar um conteúdo.',
      },
      {
        kind: 'Correção',
        title: 'Confirmação ao remarcar uma live',
        description:
          'Após a publicação, a confirmação de salvamento continua visível quando uma live muda de grupo na agenda.',
      },
      {
        kind: 'Melhoria',
        title: 'Ícones nas abas de Conteúdo',
        description:
          'Após a publicação, os ícones ao lado dos textos ajudam a reconhecer rascunhos, conteúdo publicado, atalhos da mentoria e tipos de itens arquivados.',
      },
      {
        kind: 'Melhoria',
        title: 'Edição de conteúdo no painel administrativo',
        description:
          'Após a publicação, as nove abas de Conteúdo terão ações mais fáceis de encontrar. As listas mostram o que está publicado ou em rascunho. A agenda da mentoria separa lives futuras e passadas, e Itens arquivados mostra a data e confirma a restauração.',
      },
      {
        kind: 'Melhoria',
        title: 'Meu plano no SLL',
        description:
          'Após a publicação, Meu plano mostra seu progresso e destaca a próxima tarefa. As tarefas aparecem na ordem dos dias, e os dados da loja ficam ao lado do plano no computador e abaixo dele no celular.',
      },
      {
        kind: 'Melhoria',
        title: 'Alinhamentos na plataforma',
        description:
          'Após a publicação, o menu da conta e as seções do painel administrativo ficam mais alinhados. Os títulos em Recursos do SLL seguem a margem dos cartões.',
      },
      {
        kind: 'Melhoria',
        title: 'Novo painel inicial do SLL',
        description:
          'Após a publicação, os banners aparecem antes da saudação, no topo do painel. O leitor de tela identifica os destaques e informa a posição de cada banner. A próxima aula fica em destaque no cartão do curso.',
      },
      {
        kind: 'Melhoria',
        title: 'Tela de produtos da Loja Pronta',
        description:
          'Após a atualização, o aviso de catálogo em preparação sai da tela de produtos. O atalho para escolher fornecedores pelo SellBridge continua disponível.',
      },
      {
        kind: 'Melhoria',
        title: 'Lista de fornecedores da Loja Pronta',
        description:
          'Após a atualização, a lista de fornecedores abre sem o cartão “Sua seleção”. Para retomar uma seleção salva, toque em “Ver produtos” no fornecedor escolhido.',
      },
      {
        kind: 'Melhoria',
        title: 'Fotos dos produtos dos fornecedores',
        description:
          'Após a publicação, os cartões da Loja Pronta e do SLL mostram a foto principal do produto quando ela está disponível no catálogo do SellBridge.',
      },
      {
        kind: 'Correção',
        title: 'Fornecedores com produtos disponíveis',
        description:
          'Após a publicação, a Loja Pronta e o SLL mostram apenas fornecedores com produtos ativos e aprovados. Se um fornecedor ficar sem produtos, links antigos levam de volta à lista.',
      },
      {
        kind: 'Melhoria',
        title: 'Visão geral do painel administrativo',
        description:
          'Após a publicação, será possível criar uma conta direto da Visão geral. Os indicadores ficam em blocos do mesmo tamanho, e os títulos acompanham a margem das listas. Os subitens do menu ficam recuados para indicar a qual grupo pertencem.',
      },
      {
        kind: 'Melhoria',
        title: 'Tela Online agora',
        description:
          'Após a publicação, o total de pessoas online e a contagem por aparelho ficam em destaque. A lista mostra nome, email, página aberta e último sinal tanto no computador quanto no celular.',
      },
      {
        kind: 'Melhoria',
        title: 'Busca no histórico de novidades',
        description:
          'Após a publicação, será possível buscar por palavra ou assunto na aba Novidades. Cada data mostra a quantidade de mudanças, e os títulos e as descrições ficam mais fáceis de ler.',
      },
      {
        kind: 'Melhoria',
        title: 'Configuração do suporte no WhatsApp',
        description:
          'Após a publicação, os cartões de Mylena e Dani mostram os assuntos atendidos e se cada número está configurado. Se um número precisar de correção, o painel mostra o erro no campo e mantém os números digitados.',
      },
      {
        kind: 'Melhoria',
        title: 'Lista de contas do painel',
        description:
          'Após a publicação, nomes e emails serão exibidos por inteiro. A etiqueta “Ativa” fica verde e a etiqueta “Admin” fica azul. A lista no celular mostra a situação e a data de criação de cada conta. Use “Limpar busca” para voltar à lista completa.',
      },
      {
        kind: 'Melhoria',
        title: 'Acessos das alunas',
        description:
          'Após a publicação, as opções de liberar e remover acesso aparecerão no início do formulário. No computador, o formulário e os acessos antigos a revisar ficarão em cartões do mesmo tamanho, e o fundo da barra lateral acompanhará toda a página. O histórico mostrará a conta, o motivo e a data de cada alteração. Se houver erro no envio, o painel mantém o que foi preenchido.',
      },
      {
        kind: 'Melhoria',
        title: 'Tela de contatos do painel',
        description:
          'Após a publicação, os indicadores ficam em blocos do mesmo tamanho. A busca fica visível, e os outros filtros abrem quando você precisar. A lista mostra email e WhatsApp quando os dois estiverem cadastrados e destaca os retornos de hoje e os que estão em atraso.',
      },
      {
        kind: 'Melhoria',
        title: 'Compras da Hotmart no painel',
        description:
          'Após a publicação, a aba terá atalhos para pendências, histórico e integração. Cada pendência mostra o motivo e a próxima ação. As buscas de pendências e do histórico mantêm os filtros uma da outra, e os campos de integração ficam agrupados por tokens e produtos.',
      },
      {
        kind: 'Correção',
        title: 'Alinhamento e navegação do painel',
        description:
          'Após a publicação, os cartões terão margens consistentes e os rótulos longos caberão no celular. A barra lateral rola até a aba aberta quando ela estiver fora da área visível. Os roteiros e as prévias indicam quando podem ser abertos, e o atalho da Hotmart leva direto à origem das compras.',
      },
      {
        kind: 'Melhoria',
        title: 'Menu por tarefas no painel',
        description:
          'Após a publicação, Contas, Acessos e Suporte no WhatsApp ficam em Alunas. Contatos e Compras da Hotmart ficam em Vendas, e Bling e SellBridge ficam em Integrações. O grupo da aba atual abre automaticamente, no computador e no celular.',
      },
      {
        kind: 'Melhoria',
        title: 'Escolha entre Loja Pronta e SLL',
        description:
          'Após a publicação, a tela inicial separa a etapa da sua loja das aulas do SLL. No computador, os cartões ficam do mesmo tamanho. Quando a próxima fase da loja estiver em preparação, o atalho para o curso ganha destaque.',
      },
      {
        kind: 'Melhoria',
        title: 'Atalhos para a próxima aula e etapa da loja',
        description:
          'Após a publicação, o cartão do SLL mostra o nome da aula e abre direto nela. O cartão da Loja Pronta leva à etapa disponível para sua conta. Se essa etapa estiver em preparação, o botão abre sua loja.',
      },
      {
        kind: 'Melhoria',
        title: 'Próximo passo em destaque na entrada',
        description:
          'Após a publicação, a Loja Pronta terá um cartão maior com a etapa atual, e a aula do SLL aparecerá em uma faixa logo abaixo. Os botões abrem a etapa ou a aula diretamente.',
      },
      {
        kind: 'Melhoria',
        title: 'Novo layout do perfil',
        description:
          'Após a publicação, o perfil terá atalhos para acessos, dados da conta, segurança, aparelhos, aparência e suporte. As opções de cada seção ficam juntas em um cartão, no celular e no computador.',
      },
      {
        kind: 'Correção',
        title: 'Nome e foto do perfil após salvar',
        description:
          'Após a publicação, o perfil mostra o nome atualizado assim que você salva. A foto do perfil também é atualizada no menu da conta.',
      },
      {
        kind: 'Melhoria',
        title: 'Troca de loja da Shopee',
        description:
          'Após a publicação, Minhas Lojas mostra qual loja está vinculada e tem um botão para gerenciar a conexão. Você confirma a desconexão antes de conectar outra loja. O SLL e a Loja Pronta usam a mesma conexão.',
      },
      {
        kind: 'Melhoria',
        title: 'Ajuda com a compra e o acesso',
        description:
          'Após a publicação, você pode conferir a compra na Hotmart e pedir ajuda da tela de acesso. Se o email de senha não chegar, também pode abrir o suporte sem voltar ao login.',
      },
      {
        kind: 'Melhoria',
        title: 'Próximo passo e cancelamento da entrega',
        description:
          'Após a publicação, a Loja Pronta avisa quando há algo pra você fazer ou acompanhar. Ao cancelar uma entrega, você confirma o pedido e vê o resultado na mesma tela.',
      },
      {
        kind: 'Melhoria',
        title: 'Continue sua aula no SLL',
        description:
          'Após a publicação, o celular mostra um atalho de estudo junto aos destaques e o menu chama as etapas de Método SLL. A posição do vídeo principal de uma aula em andamento fica salva na sua conta.',
      },
      {
        kind: 'Correção',
        title: 'Ponto de retomada das aulas',
        description:
          'Após a publicação, uma atualização atrasada não substitui o ponto mais recente. Se o vídeo da aula for trocado, a reprodução começa no início do vídeo novo.',
      },
      {
        kind: 'Correção',
        title: 'Troca de loja em outra aba',
        description:
          'Após a publicação, uma tela antiga avisa quando a conexão mudou. A nova loja continua conectada.',
      },
    ],
  },
  {
    date: '2026-11-25',
    changes: [
      {
        kind: 'Novo',
        title: 'Seleção de fornecedor e produtos',
        description:
          'Após a publicação, alunas poderão comparar os prazos dos fornecedores e salvar os produtos escolhidos na Loja Pronta e no SLL. A continuação no SellBridge depende da permissão para criar links de entrada.',
      },
      {
        kind: 'Novo',
        title: 'Verificação da chave SellBridge',
        description:
          'O painel administrativo permite conferir a validade e as permissões da chave do SellBridge quando ela está configurada.',
      },
      {
        kind: 'Novo',
        title: 'Fornecedores do SellBridge no SLL e na Loja Pronta',
        description:
          'Após a publicação e a configuração da integração, alunas podem explorar fornecedores abertos e consultar produtos, preços e estoque dentro da plataforma.',
      },
      {
        kind: 'Novo',
        title: 'Consultas do SellBridge no painel administrativo',
        description:
          'Após a publicação e a configuração da integração, administradores podem consultar fornecedores e os dados de lojas, catálogo, anúncios, pedidos, financeiro e chamados por organização.',
      },
      {
        kind: 'Correção',
        title: 'Filtros do SellBridge preservados',
        description:
          'O painel mantém a consulta aberta quando um período precisa de correção. Ao voltar de um registro, a busca, o período e a página da lista são preservados.',
      },
      {
        kind: 'Correção',
        title: 'Pausa nas consultas do SellBridge',
        description:
          'Quando o SellBridge atingir o limite de consultas, a plataforma aguarda o tempo indicado pelo serviço antes de enviar novas consultas.',
      },
      {
        kind: 'Correção',
        title: 'Publicação do curso do Zé Mauro',
        description:
          'Após a atualização, use Publicar alterações na lista do curso para liberar o novo título do módulo ou um vídeo salvo em rascunho. O painel mostra o título que as alunas veem e avisa quando uma aula publicada ainda está sem vídeo. Leitores de tela anunciam as ações de publicação com o mesmo texto dos botões.',
      },
    ],
  },
  {
    date: '2026-11-23',
    changes: [
      {
        kind: 'Correção',
        title: 'Atualização de segurança da plataforma',
        description:
          'Após a publicação, a plataforma passará a usar uma versão do Next.js com correções de segurança.',
      },
      {
        kind: 'Melhoria',
        title: 'Senha temporária para novas alunas',
        description:
          'Após a publicação, novas contas criadas pela Hotmart poderão entrar com a senha padrão e deverão criar uma senha pessoal antes de acessar os cursos. O link por email continua disponível. As contas existentes e as senhas da equipe não mudam.',
      },
      {
        kind: 'Melhoria',
        title: 'Aula Teste de categoria arquivada',
        description:
          'Após a atualização, a aula sai da Biblioteca do SLL e deixa de contar para o progresso da etapa.',
      },
      {
        kind: 'Melhoria',
        title: 'Visual do SLL mais próximo da versão anterior',
        description:
          'Após a atualização, o painel do SLL terá um cartão para conectar a Shopee logo abaixo da saudação. Minhas Lojas terá um cartão para adicionar loja, o Método mostrará o progresso acima das etapas, e Recursos terá cartões com ações próprias. No computador, os banners ficam mais largos e a lista de aulas aparece ao lado do vídeo quando há espaço.',
      },
      {
        kind: 'Melhoria',
        title: 'Próximos passos mais visíveis nas abas do SLL',
        description:
          'Após a atualização, Meu plano mostra a próxima ação primeiro. Comparar categorias leva direto à conexão quando falta conectar a Shopee. Na Mentoria, aulas, calendário e gravações ficam em cartões separados. Mais abas terão um atalho de volta ao painel.',
      },
      {
        kind: 'Melhoria',
        title: 'Passos do Método e catálogo mais parecidos com o SLL anterior',
        description:
          'Após a atualização, cada passo mostra o progresso mesmo fechado. Nas aulas do Método, o nome do passo fica acima do vídeo. A Biblioteca ganha atalhos para as categorias, e Cursos complementares mostra todos os cursos na grade e um atalho de volta ao Método.',
      },
      {
        kind: 'Melhoria',
        title: 'Divisórias nas abas do SLL',
        description:
          'Após a atualização, linhas ajudam a distinguir os blocos de cada aba do SLL e a separar Minha operação de Aprender no menu lateral.',
      },
      {
        kind: 'Melhoria',
        title: 'Barra lateral do SLL reorganizada',
        description:
          'Após a atualização, Recursos ficará sempre no mesmo lugar no menu. Toque na seta ao lado de Método SLL para abrir ou recolher as etapas. Ao entrar no Método, as etapas já aparecem abertas.',
      },
      {
        kind: 'Melhoria',
        title: 'Atalho removido do menu lateral do SLL',
        description:
          'Após a atualização, Comparar categorias sai do menu lateral e continua disponível pelo bloco de dados da loja em Meu plano.',
      },
      {
        kind: 'Melhoria',
        title: 'Divisória mais leve no menu do SLL',
        description:
          'Após a atualização, uma linha discreta ao lado do título Aprender ajudará a separar os grupos do menu.',
      },
      {
        kind: 'Melhoria',
        title: 'Cartões alinhados no SLL',
        description:
          'Após a atualização, os cartões de Recursos, Cursos, Biblioteca, Materiais e opções de loja ficarão alinhados nas grades. Os textos continuam aparecendo por inteiro quando a tela fica menor.',
      },
      {
        kind: 'Melhoria',
        title: 'Logos das plataformas nos cartões do SLL',
        description:
          'Após a atualização, os símbolos das plataformas aparecerão ao lado dos nomes nas abas do SLL e na escolha da loja. Recursos também mostrará os logos dos serviços externos.',
      },
      {
        kind: 'Melhoria',
        title: 'Envio de imagens nos banners do SLL',
        description:
          'Após a atualização, envie e confira a imagem do banner no painel admin. A nova arte só aparece para as alunas depois de publicar.',
      },
      {
        kind: 'Melhoria',
        title: 'SellBridge nos Recursos do SLL',
        description:
          'Após a atualização, o cartão de fornecedores em Recursos leva ao site da SellBridge.',
      },
      {
        kind: 'Melhoria',
        title: 'Suporte à mão no painel do SLL',
        description:
          'Após a atualização, toque no balão no canto inferior direito do painel do SLL para abrir os contatos de suporte.',
      },
      {
        kind: 'Melhoria',
        title: 'Aulas do SLL mais próximas do visual anterior',
        description:
          'Após a atualização, o vídeo ganhará mais espaço no computador, com a lista de aulas ao lado. O título e os botões ficam logo abaixo do vídeo. No celular, a lista aparece antes das descrições e dos materiais.',
      },
      {
        kind: 'Melhoria',
        title: 'Método e aulas mais próximos do visual anterior',
        description:
          'Após a atualização, as etapas do Método aparecem em cartões mais compactos. Na aula, a descrição fica logo abaixo do título, antes da navegação e da conclusão.',
      },
      {
        kind: 'Correção',
        title: 'Entrada no curso comprado',
        description:
          'Após a atualização, a compra do curso do Zé Mauro vai valer também para contas com uma liberação antiga sem curso definido. Ao entrar, inclusive depois de redefinir a senha, essas contas verão as aulas do Zé Mauro.',
      },
      {
        kind: 'Melhoria',
        title: 'Menu lateral mais largo no SLL',
        description:
          'Após a atualização, o menu lateral do SLL terá mais espaço no computador para ler os nomes das seções e das etapas.',
      },
      {
        kind: 'Melhoria',
        title: 'Cantos dos cartões do SLL mais discretos',
        description: 'Após a atualização, os cartões do SLL terão cantos menos arredondados.',
      },
      {
        kind: 'Melhoria',
        title: 'Textos mais diretos nas telas do SLL',
        description:
          'Após a atualização, o painel, o Método e os catálogos terão menos frases repetidas. Os botões vão indicar com mais clareza o que será aberto.',
      },
      {
        kind: 'Melhoria',
        title: 'Nomes do menu do SLL como nas aulas antigas',
        description:
          'Após a atualização, o menu usará os nomes que aparecem nas aulas antigas, como Sistema Loja Lucrativa e Ferramentas Automáticas.',
      },
      {
        kind: 'Correção',
        title: 'Primeiro acesso após a compra',
        description:
          'Após a atualização, o e-mail de primeiro acesso terá o botão “Criar minha senha”, válido por 24 horas. O convite também será enviado quando uma nova compra da Hotmart liberar acesso para uma conta que já existe e ainda não tem senha.',
      },
    ],
  },
  {
    date: '2026-11-17',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Teste de publicação de produtos em uma loja',
        description:
          'Após a atualização, será possível testar o catálogo do fornecedor e a publicação em uma única loja, sem interromper a conexão das demais com a Shopee. O teste depende do catálogo e da loja piloto configurados.',
      },
      {
        kind: 'Melhoria',
        title: 'Contato do Michael no curso do Zé Mauro',
        description:
          'Após a atualização, abra Suporte no menu do curso do Zé Mauro para falar com Michael pelo WhatsApp.',
      },
    ],
  },
  {
    date: '2026-11-16',
    changes: [
      {
        kind: 'Novo',
        title: 'Suporte no menu do SLL',
        description:
          'Após a atualização, abra Suporte logo abaixo de Cursos complementares para ver os contatos de ajuda no WhatsApp.',
      },
      {
        kind: 'Novo',
        title: 'Suporte no WhatsApp do curso do Zé Mauro',
        description:
          'Após a atualização, o menu do curso do Zé Mauro terá um atalho para falar diretamente com o suporte dele no WhatsApp. O contato da Pri continua separado.',
      },
    ],
  },
  {
    date: '2026-11-13',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Prints e conversas salvas nas representantes digitais',
        description:
          'Após a atualização, com a conversa no SLL disponível, você poderá enviar prints e retomar suas mensagens recentes ao voltar à mesma representante.',
      },
      {
        kind: 'Melhoria',
        title: 'Compras de duas contas da Hotmart',
        description:
          'Após a atualização, o painel poderá guardar um segundo token da Hotmart sem substituir o atual. Depois de configurado, os novos produtos da Loja Pronta e do SLL poderão liberar acesso junto com os produtos anteriores. O histórico aceita busca por ID da Hotmart.',
      },
      {
        kind: 'Novo',
        title: 'Mentoria com Zé Mauro no SLL',
        description:
          'Após a atualização, a aba Mentoria C/ Zé Mauro aparece no menu do SLL. Aulas, lives e gravações ficam disponíveis para quem tem uma compra válida da mentoria, depois que o produto for configurado e os conteúdos forem publicados.',
      },
      {
        kind: 'Correção',
        title: 'Reembolsos da mentoria',
        description:
          'Após a atualização, a Escala Shop vai conferir o código e o ID do produto ao associar um reembolso à compra. Um reembolso da mesma compra bloqueia a mentoria mesmo se o produto estiver temporariamente sem configuração.',
      },
      {
        kind: 'Melhoria',
        title: 'Busca no histórico da Hotmart',
        description:
          'Após a atualização, será possível buscar avisos da Hotmart pelo nome ou código do produto ou pela transação. Isso ajuda a conferir compras que já chegaram à Escala Shop.',
      },
      {
        kind: 'Correção',
        title: 'Salvamento da agenda da mentoria',
        description:
          'Após a atualização, o painel vai conferir o acesso antes de salvar uma alteração e informar quando uma live já tiver sido removida.',
      },
    ],
  },
  {
    date: '2026-11-12',
    changes: [
      {
        kind: 'Novo',
        title: 'Email automático para criar a primeira senha',
        description:
          'Após a atualização, quando uma compra aprovada pela Hotmart liberar o acesso de uma nova aluna, ela receberá um link no email da compra para criar a própria senha. Se o link vencer, ela poderá pedir outro na tela de entrada.',
      },
      {
        kind: 'Novo',
        title: 'Recuperação de acesso sem esperar pelo email',
        description:
          'Após a atualização, uma admin poderá gerar uma senha temporária para uma aluna com conta ativa e email confirmado. A aluna poderá entrar com essa senha e precisará criar a própria na hora.',
      },
      {
        kind: 'Correção',
        title: 'Mais clareza ao abrir páginas e preparar anúncios da Shopee',
        description:
          'Após a atualização, se uma página demorar para abrir, aparecerá um botão para tentar de novo. Em Produtos recuperados, a autorização funcionará mesmo sem JavaScript. A preparação do anúncio vai mostrar quando estiver consultando a Shopee e avisar se a consulta demorar demais.',
      },
      {
        kind: 'Correção',
        title: 'Desconexão durante a publicação de produtos recuperados',
        description:
          'Após a atualização, se você desconectar a loja durante uma publicação, o sistema impedirá novos envios daquela publicação. Se algo já tiver sido enviado, confira a situação do anúncio na Shopee.',
      },
      {
        kind: 'Correção',
        title: 'Nova confirmação ao reconectar a loja da Shopee',
        description:
          'Após a atualização, se você desconectar e reconectar a mesma loja, prepare e confirme novamente os anúncios recuperados que ainda aguardavam envio. A fila não usa a confirmação anterior.',
      },
      {
        kind: 'Correção',
        title: 'Mais estabilidade na preparação de anúncios da Shopee',
        description:
          'Após a atualização, o sistema corrige uma falha ao baixar imagens de fornecedores e respeita o limite de atributos ao preparar anúncios recuperados.',
      },
      {
        kind: 'Correção',
        title: 'Validade do acesso da equipe à conta da aluna',
        description:
          'Após a atualização, a plataforma encerra a visita se não conseguir confirmar que ela ainda está dentro do prazo.',
      },
      {
        kind: 'Correção',
        title: 'Email de primeiro acesso respeita a validade da compra',
        description:
          'Após a atualização, se o acesso vencer antes do envio, a aluna não receberá um convite atrasado para criar a senha.',
      },
      {
        kind: 'Melhoria',
        title: 'Monitoramento dos arquivos da plataforma',
        description:
          'Após a atualização, verificações simultâneas da disponibilidade dos arquivos usam uma única consulta, inclusive quando o armazenamento está fora do ar.',
      },
      {
        kind: 'Correção',
        title: 'Limpeza de dados de chamados antigos',
        description:
          'Após a atualização, a limpeza de chamados antigos também vai remover nomes de anexos já apagados e comentários de avaliações que passaram do prazo. Se houver uma falha, a plataforma poderá retomar a limpeza no mesmo dia.',
      },
      {
        kind: 'Correção',
        title: 'Data da compra ao liberar acesso manual',
        description:
          'Após a atualização, a data da compra só será aceita quando o dia começar no horário de Brasília.',
      },
      {
        kind: 'Melhoria',
        title: 'Proteção na entrada e na recuperação de senha',
        description:
          'Após a atualização, endereços de internet equivalentes serão tratados da mesma forma ao aplicar o limite de tentativas.',
      },
      {
        kind: 'Correção',
        title: 'Criação de contas no painel administrativo',
        description:
          'Após a atualização, a conta e os acessos escolhidos serão salvos juntos. Se houver uma falha, a administração poderá tentar de novo com o mesmo email.',
      },
      {
        kind: 'Correção',
        title: 'Links de recuperação após mudanças na conta',
        description:
          'Após a atualização, links de recuperação já emitidos perderão a validade quando a senha mudar ou quando o email for trocado pelo painel. Se precisar recuperar o acesso, peça um novo link.',
      },
      {
        kind: 'Correção',
        title: 'Confirmação de email vinculada à conta',
        description:
          'Após a atualização, o link de confirmação valerá uma vez para a conta que o solicitou. Se você receber um aviso de link inválido, entre com seu email e sua senha para pedir outro.',
      },
      {
        kind: 'Melhoria',
        title: 'Links do suporte no WhatsApp',
        description:
          'Após a atualização, o redirecionamento abrirá o WhatsApp enquanto a plataforma registra o clique em segundo plano. A contagem vai ignorar pré-carregamentos do navegador e limitar registros repetidos.',
      },
      {
        kind: 'Correção',
        title: 'Reembolsos e avisos repetidos da Hotmart',
        description:
          'Após a atualização, um reembolso recebido com atraso será aplicado à compra certa. Avisos repetidos só poderão alterar a compra original. Reembolsos ignorados antes da correção poderão aparecer nas pendências para nova tentativa.',
      },
      {
        kind: 'Correção',
        title: 'Revogação de acesso no painel',
        description:
          'Após a atualização, remover o acesso de uma conta também vai bloquear as liberações e compras daquela área quando a matrícula estiver ausente. Se o email mudar durante a operação, o painel vai pedir que você confira o endereço.',
      },
      {
        kind: 'Correção',
        title: 'Acesso ao curso de cada especialista',
        description:
          'Após a atualização, a preferência salva só vai abrir o curso de um especialista se a compra ou a liberação daquele curso ainda estiver válida.',
      },
      {
        kind: 'Correção',
        title: 'Verificação de acesso aos materiais do SLL',
        description:
          'Após a atualização, capas, imagens e materiais vão consultar seu acesso ao abrir. Se uma imagem for atualizada, reabra a aula ou o curso para carregar a versão atual.',
      },
      {
        kind: 'Melhoria',
        title: 'Importação e exportação de contatos',
        description:
          'Após a atualização, a importação gravará os contatos em grupos e a exportação buscará apenas os campos que entram na planilha. Contatos duplicados continuarão sendo ignorados na importação.',
      },
      {
        kind: 'Correção',
        title: 'Foco visível nos menus laterais',
        description:
          'Após a atualização, ao navegar com a tecla Tab no painel ou no SLL, o destaque do item ficará visível mesmo perto da borda do menu.',
      },
      {
        kind: 'Correção',
        title: 'Progresso do Método SLL em várias abas',
        description:
          'Após a atualização, se você desfizer uma conclusão que abriu outra etapa, uma aba antiga só poderá registrar progresso se a aula ainda estiver disponível.',
      },
      {
        kind: 'Correção',
        title: 'Lista de pessoas online mais estável',
        description:
          'Após a atualização, dados inválidos sobre a aula ou o aparelho não vão interromper a lista de pessoas online. Avisos de presença muito frequentes serão limitados.',
      },
      {
        kind: 'Correção',
        title: 'Restauração de versões no painel',
        description:
          'Após a atualização, se duas pessoas restaurarem o mesmo conteúdo ao mesmo tempo, cada restauração vai usar a versão anterior disponível na sua vez.',
      },
      {
        kind: 'Correção',
        title: 'Validação de materiais antes de publicar aulas',
        description:
          'Após a atualização, materiais com tamanho de arquivo inválido precisarão ser corrigidos antes de publicar a aula.',
      },
      {
        kind: 'Correção',
        title: 'Ordem das trilhas no painel',
        description:
          'Após a atualização, os botões Subir e Descer vão mover cada trilha dentro da sua própria lista. Criações e restaurações simultâneas receberão posições distintas.',
      },
      {
        kind: 'Correção',
        title: 'Ordem de banners e recursos no painel',
        description:
          'Após a atualização, se alguém arquivar um banner ou recurso enquanto outra pessoa arrasta a lista, o painel vai pedir que a lista seja atualizada antes de salvar a ordem.',
      },
      {
        kind: 'Correção',
        title: 'Vínculos de aulas na instalação do SLL',
        description:
          'Nas novas instalações após a atualização, os recursos da Pri e os roteiros iniciais do assistente serão vinculados às aulas publicadas do catálogo da Pri.',
      },
      {
        kind: 'Correção',
        title: 'Downloads dos materiais das calculadoras do SLL',
        description:
          'Após a atualização, o link de download deixa de funcionar assim que o recurso é arquivado. Se houver uma falha ao abrir o arquivo, a plataforma vai avisar para tentar novamente mais tarde.',
      },
      {
        kind: 'Correção',
        title: 'Acesso aos vídeos e legendas da Loja Pronta',
        description:
          'Após a atualização, a plataforma vai conferir o acesso ao abrir um vídeo ou uma legenda e ao buscar um trecho do vídeo. Quando um vídeo e sua legenda forem trocados juntos, a plataforma vai publicar os dois na mesma atualização.',
      },
      {
        kind: 'Correção',
        title: 'Acesso às fotos de perfil e aos logos da loja',
        description:
          'Após a atualização, ao abrir uma foto de perfil ou um logo da loja, o navegador vai consultar a plataforma para confirmar que a imagem ainda está disponível para aquela conta. A nova foto e o nome escolhido vão aparecer assim que forem salvos.',
      },
      {
        kind: 'Correção',
        title: 'Planilha e retomada da entrega assistida',
        description:
          'Após a atualização, a plataforma vai conferir a planilha antes de aceitar a entrega. Se uma oferta mudar durante a conferência, será preciso revisar a seleção. Se a entrega for liberada e assumida de novo, a pessoa responsável precisará abrir um novo formulário para confirmar os anúncios.',
      },
      {
        kind: 'Correção',
        title: 'Acesso à Shopee na entrega assistida',
        description:
          'Após a atualização, apenas a pessoa responsável pela entrega poderá consultar o login e a senha da Shopee. O painel só mostra os dados ao tocar em Mostrar acesso à loja e registra quem fez a consulta.',
      },
      {
        kind: 'Correção',
        title: 'Prévia e download do kit de banners',
        description:
          'Após a atualização, se a marca, a aprovação do kit ou o acesso mudar enquanto o banner estiver sendo preparado, a plataforma vai conferir a versão novamente antes de entregar o arquivo.',
      },
      {
        kind: 'Correção',
        title: 'Envios após reconectar a loja da Shopee',
        description:
          'Após a atualização, se uma alteração de anúncio ainda estiver na fila quando você reconectar a loja, prepare a alteração de novo. A marca já confirmada poderá entrar na fila com a nova conexão. Se o resultado de um envio estiver a conferir, consulte a Shopee antes de tentar novamente.',
      },
    ],
  },
  {
    date: '2026-11-11',
    changes: [
      {
        kind: 'Correção',
        title: 'Conexão com a Shopee mais clara',
        description:
          'Após a atualização, a tela vai orientar a escolha de Brasil na Shopee. A confirmação só aparece quando há uma autorização salva. Lojas de teste terão um aviso próprio.',
      },
      {
        kind: 'Correção',
        title: 'Mais controle sobre a conexão com a Shopee',
        description:
          'Após a atualização, consultar a conexão deixa de tentar renovar o acesso. Desconectar impede novos envios de anúncios. Você poderá trocar de loja em Produtos recuperados, e uma tentativa vencida iniciada no SLL volta à tela do SLL. A loja de teste terá um vínculo separado da loja real.',
      },
    ],
  },
  {
    date: '2026-11-10',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Imagens abrem mais rápido',
        description:
          'Após a atualização, a foto de perfil, os banners e as capas do SLL e as imagens das aulas ficarão guardadas no navegador. Ao voltar para uma página, elas aparecerão na hora. Quando uma imagem for trocada, a nova aparecerá normalmente.',
      },
      {
        kind: 'Melhoria',
        title: 'Banco de dados mais leve',
        description:
          'Após a atualização, as telas de anúncios, plano e comparação de categorias do SLL vão buscar menos dados. O perfil, a conta no admin e a loja anterior vão carregar as informações ao mesmo tempo. Sessões vencidas há mais de uma semana serão apagadas sozinhas. Na lista de online, a aluna aparece até 2 minutos depois do último aviso, em vez de 90 segundos.',
      },
      {
        kind: 'Melhoria',
        title: 'Vídeo da aula começa a carregar antes',
        description:
          'Após a atualização, o vídeo principal das aulas do SLL e do curso do Zé Mauro começará a carregar junto com a página, sem esperar o resto. O aviso de presença também vai esperar a página terminar de abrir.',
      },
      {
        kind: 'Melhoria',
        title: 'Passo a passo pra liberar a loja na entrega assistida',
        description:
          'Após a atualização, a tela de entrega vai mostrar o caminho oficial da Shopee pra cliente criar um membro na Plataforma de Subcontas, com links pra Central do Vendedor. Ela cola o ID e a senha desse membro na própria tela, sem passar a senha da loja. Em /admin/entregas, o atendente vê esse acesso enquanto cuida da entrega, e a senha é apagada quando a loja fica pronta. A entrega assistida continua em piloto, só para a conta configurada.',
      },
      {
        kind: 'Correção',
        title: 'Aviso da fila de entregas atualizado',
        description:
          'Após a atualização, o aviso de "em breve" em Entregas de lojas deixa de citar a subconta da Shopee e passa a dizer o que falta configurar: o modelo de importação, o fornecedor e a conta do teste.',
      },
    ],
  },
  {
    date: '2026-11-09',
    changes: [
      {
        kind: 'Correção',
        title: 'Senha individual no primeiro acesso',
        description:
          'Após a publicação da atualização, quem comprou pela Hotmart poderá criar a primeira senha pelo email da compra. Quem ainda usa a senha compartilhada precisará criar uma senha própria. As senhas pessoais serão preservadas.',
      },
      {
        kind: 'Correção',
        title: 'Novo acesso ao mudar para admin',
        description:
          'Após a atualização, mudar uma conta para admin encerra as sessões anteriores. A pessoa cria uma nova senha pelo email antes de acessar o painel.',
      },
      {
        kind: 'Correção',
        title: 'Retomada da entrega assistida',
        description:
          'Quando o piloto estiver disponível, a administração poderá trocar o atendente ou pedir uma nova aprovação para os produtos restantes. Os anúncios já confirmados ficam salvos.',
      },
      {
        kind: 'Correção',
        title: 'Validação de dados mais segura',
        description:
          'A atualização inclui uma correção na biblioteca que confere os dados recebidos pela plataforma.',
      },
      {
        kind: 'Melhoria',
        title: 'Novo modelo para criar logos',
        description:
          'A geração de logos vai usar um novo modelo após a atualização. Se a criação por IA não estiver configurada, ela aparecerá como em breve e nenhuma tentativa será usada. Você ainda poderá enviar seu próprio logo.',
      },
      {
        kind: 'Correção',
        title: 'Texto completo nos banners',
        description:
          'Após a atualização, nomes e frases largos passarão para a próxima linha para caber na imagem do banner.',
      },
    ],
  },
  {
    date: '2026-11-08',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Teste da entrega assistida em uma loja',
        description:
          'A entrega assistida poderá ser testada com uma única aluna e uma única loja da Shopee. A solicitação só abre depois da configuração do piloto.',
      },
    ],
  },
  {
    date: '2026-11-07',
    changes: [
      {
        kind: 'Novo',
        title: 'Entrega assistida da Loja Pronta',
        description:
          'A cliente personaliza e aprova a marca. A fila do suporte reúne o logo e a planilha dos cinco primeiros produtos e permite acompanhar a confirmação dos anúncios. Novas solicitações dependem da configuração do modelo da Shopee e da validação em uma loja piloto.',
      },
    ],
  },
  {
    date: '2026-11-03',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Novas responsáveis pelo suporte',
        description:
          'Os contatos de Rackel e Nabila deixam de ser usados. O painel permite atualizar um único WhatsApp por responsável. Sem número configurado, o assunto mostra “Em breve”.',
      },
      {
        kind: 'Correção',
        title: 'Atualização de segurança da plataforma',
        description:
          'Após a publicação desta atualização, a plataforma passa a usar uma versão com correções de segurança no processamento de imagens e no envio de formulários.',
      },
      {
        kind: 'Correção',
        title: 'Divisão atualizada do suporte',
        description:
          'Após a publicação desta atualização, Dani atende dúvidas sobre aulas, ouvidoria, reembolso e Reclame Aqui. Mylena atende dúvidas sobre acesso, erros e Envio Velox. Reembolso e Reclame Aqui ganham atalhos para o WhatsApp da Dani no perfil.',
      },
    ],
  },
  {
    date: '2026-10-29',
    changes: [
      {
        kind: 'Correção',
        title: 'Compra preservada após troca de email',
        description:
          'Após a publicação desta atualização, novos avisos da mesma compra mantêm o acesso na conta original, mesmo se o email mudar ou passar a ser usado por outra conta.',
      },
      {
        kind: 'Correção',
        title: 'Conferência de anúncios ativos',
        description:
          'Após a publicação desta atualização, a conferência de uma publicação com resultado incerto só confirma anúncios ativos na Shopee. Anúncios desativados ou bloqueados não iniciam o período de observação. A publicação real continua dependendo da liberação da integração.',
      },
      {
        kind: 'Correção',
        title: 'Envio da marca após trocar a conexão',
        description:
          'Após a publicação desta atualização, um envio pendente de uma loja ou aplicativo anterior deixa de impedir o envio da marca na conexão atual. Pendências da mesma conexão continuam pedindo conferência. O envio real depende da liberação da integração.',
      },
      {
        kind: 'Correção',
        title: 'Vencimento dos acessos liberados no painel',
        description:
          'Após a publicação e a atualização do banco, liberar um produto ou criar uma conta com acesso passa a exigir um prazo por produto. A compra original pode ser usada para calcular um ano, sem reiniciar a validade. Acessos antigos sem data aparecem para revisão; a conferência pelos registros de compra precisa ser executada separadamente. Importar lojas antigas deixa de criar acesso sem vencimento.',
      },
    ],
  },
  {
    date: '2026-10-28',
    changes: [
      {
        kind: 'Melhoria',
        title: 'Pedidos de privacidade pelo WhatsApp',
        description:
          'Após a publicação desta atualização, os dois contatos da Política de Privacidade passam a usar o WhatsApp configurado para acesso e suporte. A página deixa de oferecer links de e-mail e orienta como enviar pedidos sobre dados pessoais pelo WhatsApp.',
      },
      {
        kind: 'Melhoria',
        title: 'Contatos de suporte somente pelo WhatsApp',
        description:
          'Após a publicação desta atualização, o perfil deixa de oferecer contato com o suporte por e-mail. A ajuda para trocar o e-mail e continuar um acesso usa o WhatsApp configurado para acesso e erros. Sem número configurado, não há encaminhamento para e-mail.',
      },
      {
        kind: 'Melhoria',
        title: 'Atendimento concentrado no WhatsApp',
        description:
          'Após a publicação desta atualização, o atendimento passa a ser pelo WhatsApp. As telas de chamados, os formulários e a fila da equipe são retirados. Os contatos continuam no perfil e na ajuda para entrar; os registros anteriores ficam preservados.',
      },
      {
        kind: 'Melhoria',
        title: 'Relatórios do suporte com menos processamento',
        description:
          'Após a publicação desta atualização, o relatório de desempenho passa a organizar os dados por chamado e reaproveitar os cálculos da mesma consulta. Isso reduz o processamento de históricos maiores, mantendo as regras de notas, prazos e retornos.',
      },
      {
        kind: 'Melhoria',
        title: 'Banners reaproveitam a mesma prévia',
        description:
          'Após a publicação desta atualização, prévias e downloads da mesma versão passam a reaproveitar a imagem pronta. A geração simultânea tem limite para reduzir picos de memória. O acesso à conta e a aprovação para baixar continuam sendo conferidos a cada pedido.',
      },
      {
        kind: 'Correção',
        title: 'Recursos liberados ao preparar fotos',
        description:
          'Após a publicação desta atualização, a preparação de fotos e logos libera os recursos de imagem também quando o navegador não consegue concluir o processamento.',
      },
      {
        kind: 'Melhoria',
        title: 'Menos processamento quando o banco está indisponível',
        description:
          'Após a publicação desta atualização, o limite temporário em memória evita repetir verificações completas quando está cheio. Os limites ativos continuam preservados.',
      },
      {
        kind: 'Correção',
        title: 'Gravação e limite dos chamados',
        description:
          'Após a publicação desta atualização, envios simultâneos passam a respeitar o limite de três chamados abertos. As respostas do suporte também passam a usar a mesma conexão do banco durante a gravação, evitando falhas quando vários envios chegam juntos.',
      },
      {
        kind: 'Correção',
        title: 'Anexos preservados quando o link falha',
        description:
          'Após a publicação desta atualização, uma falha ao enviar o link de acesso não apaga os anexos de um chamado já salvo. Repetir o mesmo envio tenta mandar o link novamente, sem abrir outro chamado.',
      },
      {
        kind: 'Correção',
        title: 'Conferência do estoque das variações',
        description:
          'Após a publicação desta atualização, a ativação dos anúncios também confere o estoque de cada variação. Estoques diferentes ou ausentes pedem conferência. A publicação real continua dependendo das liberações e do piloto da integração.',
      },
      {
        kind: 'Melhoria',
        title: 'Carregamento das aulas do Zé Mauro',
        description:
          'Após a publicação desta atualização, o curso reaproveita o catálogo publicado e carrega o conteúdo completo apenas da aula aberta. O acesso e o progresso continuam sendo conferidos por conta.',
      },
      {
        kind: 'Correção',
        title: 'Estabilidade na atualização do fornecedor',
        description:
          'Após a publicação desta atualização, falhas ao encerrar uma atualização do fornecedor deixam de manter uma conexão do banco ocupada. A disponibilidade do catálogo continua dependendo da configuração e dos dados reais do fornecedor.',
      },
      {
        kind: 'Novo',
        title: 'Histórico de novidades no painel',
        description:
          'A administração agora tem uma página para consultar as mudanças da plataforma por data. O histórico fica no menu do painel e é exclusivo para administradores.',
      },
      {
        kind: 'Melhoria',
        title: 'Avisos dos chamados por e-mail desativados',
        description:
          'Após a publicação desta atualização, as atualizações dos chamados, os avisos à equipe, os alertas de atraso e os resumos deixam de ser enviados por e-mail. As respostas continuam no suporte da plataforma. Os e-mails de acesso, recuperação de senha e o link do chamado aberto sem login continuam funcionando.',
      },
    ],
  },
  {
    date: '2026-10-27',
    changes: [
      {
        kind: 'Novo',
        title: 'Chamados de suporte',
        description:
          'Foram adicionadas as telas de chamados das alunas, a fila de atendimento e as configurações de equipe. O painel permite acompanhar respostas, prioridades e prazos.',
      },
      {
        kind: 'Melhoria',
        title: 'Acesso de suporte à conta da aluna',
        description:
          'As visitas de atendimento passam a ter limite de tempo, registro das ações e aviso na tela. Cada pessoa da equipe pode manter apenas uma visita aberta por vez.',
      },
      {
        kind: 'Melhoria',
        title: 'Retomada de lojas anteriores',
        description:
          'As lojas salvas destacam a opção de retomar o trabalho. O caminho leva à importação ou à revisão dos produtos daquela loja e explica o que ainda depende de conexão ou liberação.',
      },
      {
        kind: 'Melhoria',
        title: 'Aulas concluídas mais fáceis de encontrar',
        description:
          'A lista do SLL destaca as aulas concluídas em verde, com uma marca de conclusão. A aula atual mantém o destaque roxo.',
      },
    ],
  },
  {
    date: '2026-10-26',
    changes: [
      {
        kind: 'Melhoria',
        title: 'A plataforma passa a se chamar Escala Shop',
        description:
          'O endereço de acesso passa a ser membros.escalashop.com.br. Contas, compras e progresso são preservados, e os links antigos continuam encaminhando para o novo endereço.',
      },
      {
        kind: 'Novo',
        title: 'Catálogo recuperado de lojas anteriores',
        description:
          'Os produtos recuperados podem ser importados para uma lista particular de revisão, com fotos, variações, nomes, descrições e preços. A importação salva rascunhos; a publicação na Shopee ainda depende das regras de liberação.',
      },
      {
        kind: 'Novo',
        title: 'Área independente do curso Zé Mauro',
        description:
          'O curso ganhou navegação e progresso próprios, separados do curso da Pri. As aulas sem gravação fornecida aparecem como “Em breve”.',
      },
      {
        kind: 'Correção',
        title: 'Letras e acentos nos banners',
        description:
          'As fontes usadas na exportação foram incluídas no servidor para corrigir letras ausentes e caracteres em forma de quadradinhos. Os arquivos podem ser gerados novamente na página de banners.',
      },
      {
        kind: 'Melhoria',
        title: 'Compras pendentes da Hotmart',
        description:
          'A administração ganhou avisos e busca de eventos pendentes, com opções de configuração e recuperação das compras elegíveis. Produtos não identificados continuam sem liberar acesso automaticamente.',
      },
    ],
  },
];
