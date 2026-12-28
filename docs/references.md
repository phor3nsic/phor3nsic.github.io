# Acervo de pesquisas, referências e reconhecimentos

A página `/references/` usa o tema do site, um globo pixelado interativo e uma lista de registros com busca e filtros. O globo agrupa os registros pelo país da **fonte ou organização publicadora**. A página permanece legível sem JavaScript.

A regra de localização é: `location` preenchida tem prioridade; caso contrário, o domínio do link determina uma estimativa de país (`.br` → Brazil, `.cn` → China, `.co.uk` → United Kingdom); sem correspondência, o padrão é USA. As estimativas e o padrão aparecem identificados nos cards. Domínios de país usados também como domínios genéricos seguem a mesma regra: por exemplo, `.me` é associado a Montenegro. Isso representa uma inferência pelo domínio, sem afirmar a localização física do autor.

O acervo inicial tem oito registros: cinco CVEs já citados no About, uma indicação na PortSwigger, um reconhecimento registrado no perfil da Intigriti e uma citação independente no Medium. A indicação da PortSwigger é identificada como indicação da comunidade, sem afirmar que ganhou o Top 10. Este é o ponto de partida do acervo, não uma varredura histórica completa.

## Onde salvar os resultados

Use o próprio repositório `phor3nsic/phor3nsic.github.io`. O arquivo `_data/references.json` é a fonte única. O Jekyll gera tanto os cards quanto `assets/data/references.json` a partir dele; não edite a cópia gerada. Não é necessário banco de dados.

O globo lê os dados incorporados ao HTML no mesmo build dos cards, evitando que uma cópia JSON antiga em cache gere divergências. O JSON público continua disponível para integrações. Os arquivos de estilo e JavaScript da página têm uma versão por build.

Os marcadores e os botões de país acompanham a categoria e a busca; selecionar um país filtra os cards. A linha de cobertura distingue localizações preenchidas, estimadas pelo domínio e atribuídas ao padrão USA. O painel de um país conta as fontes que correspondem aos filtros atuais, mesmo quando elas ficam em cidades diferentes. A resolução acontece no build do Jekyll e o globo lê os mesmos países dos cards, sem depender de um serviço de geolocalização ou de outro JSON em cache.

Cada entrada usa estes campos. Este é um exemplo de formato; não publique como uma referência real:

```json
{
  "entries": [
    {
      "id": "identificador-estavel-da-referencia",
      "title": "Título da publicação",
      "category": "mention",
      "publisher": "Nome da fonte",
      "url": "https://example.org/publicacao",
      "published_on": null,
      "verified_on": "2026-12-28",
      "summary": "Breve descrição factual da referência e da sua relação com a pesquisa.",
      "evidence_url": "https://example.org/publicacao",
      "tags": ["Research citation"],
      "location": null
    }
  ]
}
```

- `category`: `cve`, `recognition`, `mention` ou `research`.
- `id`: identificador estável, em minúsculas, com hífens. Preserve-o nas atualizações.
- `published_on`: data real da publicação em `YYYY-MM-DD`, ou `null` se desconhecida.
- `verified_on`: data em que a fonte e a atribuição foram conferidas. Use a data da execução real.
- `evidence_url`: página pública que sustenta a atribuição ou o reconhecimento. Pode ser a própria fonte.
- `location`: `null` quando desconhecida; nesse caso, a página aplica a inferência pelo domínio e o padrão USA. Quando confirmada, use `{ "country_code": "GB", "country": "United Kingdom", "label": "PortSwigger · Knutsford", "lat": 53.3, "lon": -2.37, "source_url": "https://portswigger.net/about/contact" }`. Esse campo guarda a localização preenchida com evidência; as estimativas visuais não são gravadas nele como se fossem confirmadas.

Os textos da interface e dos registros seguem o inglês já utilizado no site.

## Importação local

O importador usa somente Python 3 e preserva registros existentes:

```sh
python3 scripts/references.py validate
python3 scripts/references.py import /caminho/resultado-semanal.json --dry-run
python3 scripts/references.py import /caminho/resultado-semanal.json
```

O lote pode ser um objeto com `entries` ou um array de entradas. A importação valida o lote inteiro antes de gravar, atualiza registros por ID e evita duplicatas da mesma URL dentro de uma categoria. Quando uma URL já conhecida chega com outro ID, o ID existente é preservado. Uma nova verificação pode atualizar o registro; repetir o mesmo lote não gera mudanças. Campos desconhecidos e dados inválidos interrompem a importação.

Depois da importação, envie o arquivo `_data/references.json` ao GitHub no fluxo habitual de commit e push. O site é atualizado pelo GitHub Pages.

## Recebimento automático pelo GitHub

O workflow `.github/workflows/references.yml` oferece duas entradas:

1. **GitHub → Actions → References archive → Run workflow**: cole o JSON no campo `entries`.
2. Um agente com acesso autenticado ao GitHub envia o evento `references-found`, com `client_payload.entries` contendo o lote.

Exemplo em um ambiente com GitHub CLI já autenticado e permissão de escrita no repositório:

```sh
python3 - /caminho/resultado-semanal.json > /tmp/references-dispatch.json <<'PY'
import json, sys
from pathlib import Path
batch = json.loads(Path(sys.argv[1]).read_text())
entries = batch['entries'] if isinstance(batch, dict) else batch
print(json.dumps({'event_type': 'references-found', 'client_payload': {'entries': entries}}))
PY
gh api --method POST repos/phor3nsic/phor3nsic.github.io/dispatches --input /tmp/references-dispatch.json
```

O workflow valida os dados, importa o lote, cria um commit apenas se houver alterações e solicita um rebuild do GitHub Pages. Ele precisa estar na branch padrão e o Actions precisa estar habilitado. A branch deve permitir esse push automatizado. A configuração de publicação esperada é **Deploy from a branch**, da branch padrão e diretório `/`, como neste site Jekyll. Se a publicação for migrada para um workflow próprio, adapte a etapa final para disparar esse deploy.

O workflow usa `GITHUB_TOKEN` com `contents: write` e `pages: write`. A chamada explícita de rebuild existe porque commits feitos por esse token não acionam sozinhos um build do Pages. Referências oficiais: [eventos externos](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#repository_dispatch), [comportamento do token](https://docs.github.com/en/actions/concepts/security/github_token) e [solicitação de build](https://docs.github.com/en/rest/pages/pages#request-a-github-pages-build).

Para enviar o evento, o agente externo usa sua própria autenticação, limitada a este repositório. Não coloque tokens em arquivos do site ou no prompt da tarefa. Lotes grandes podem ser importados localmente e enviados por commit, evitando os limites de payload do GitHub.

## Conectar à varredura semanal existente

O prompt pronto está em [`weekly-reference-scan.md`](weekly-reference-scan.md). Adicione essas instruções à tarefa que já faz a pesquisa; mantenha o agendamento atual.

Uma tarefa do ChatGPT que apenas pesquisa e entrega texto pode gerar o JSON, mas não ganha acesso de escrita ao GitHub por este código. A publicação totalmente automática depende de o ambiente dessa tarefa conseguir enviar o evento autenticado ou executar o importador e o push. Sem essa capacidade, use o JSON retornado na entrada manual do workflow. Esta implementação prepara o recebimento; não modifica nem cria uma tarefa agendada.

## Desenvolvimento

```sh
python3 -m unittest discover -s scripts -p 'test_*.py'
jekyll build
jekyll serve
```

Os testes Python verificam também a tabela de países. Quando o Jekyll está disponível, compilam registros de exemplo para conferir `.br`, `.cn`, subdomínios, precedência da localização preenchida, domínio desconhecido e padrão USA.

Com o pacote npm Playwright e o Chromium disponíveis no ambiente de desenvolvimento, rode `node scripts/test_reference_atlas.cjs http://127.0.0.1:4000/references/` contra o site local. A verificação cobre contadores do globo, filtros, dados do mesmo build, origens inferidas e telas menores.

O globo usa Canvas 2D sem biblioteca externa, com rotação por arraste ou setas do teclado, zoom, pausa e seleção de fontes. A animação respeita redução de movimento e pausa fora da tela. Os pontos terrestres ficam em `assets/data/globe-land.json`, derivados do mapa de terras 1:110m da [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), de domínio público. O campo `source` nesse JSON identifica o arquivo original.

A tabela `_data/reference_countries.json` associa domínios de país a nomes e coordenadas representativas, derivadas dos pontos de rótulo da Natural Earth 1:50m. O alias `.uk` usa o código GB. Nomes e coordenadas representativos servem à visualização do país, não à localização exata do site.
