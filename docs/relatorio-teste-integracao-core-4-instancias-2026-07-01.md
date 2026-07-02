# Relatorio de teste — Integracao com Core e 4 instancias

Data: 01/07/2026  
Responsavel: Luiz Davi  
Projeto: RideFleet / projeto-sd  
Core remoto: `http://192.168.18.214:8080`  
Maquina do cliente: `192.168.18.29`

## Objetivo

Validar manualmente a integracao do nosso servico com o Core usando quatro instancias separadas do cliente RideFleet, cada uma representando um grupo diferente.

A ideia do teste foi simular um cenario distribuido:

- uma instancia sem motorista disponivel solicita uma corrida;
- essa instancia delega a corrida para o Core;
- o Core realiza o leilao entre as outras instancias;
- uma instancia parceira vence;
- a corrida e recebida pela vencedora;
- a saga e avancada ate `COMPLETED`.

## Ambiente usado

O Core foi executado em outra maquina:

```txt
Core: http://192.168.18.214:8080
Health do Core: http://192.168.18.214:8080/api/v1/health
```

Na minha maquina foram executadas quatro instancias reais do nosso projeto:

```txt
api-a / group-17a -> http://localhost:3200
api-b / group-17b -> http://localhost:3100
api-c / group-17c -> http://localhost:3300
api-d / group-17d -> http://localhost:3400
```

Cada instancia subiu com banco Postgres e Redis proprios.

Para este teste foi usado um compose auxiliar local temporario, criado apenas para a validacao manual:

```txt
infra/compose/docker-compose.remote-core-4.yml
```

Esse arquivo nao faz parte do fluxo normal do projeto e foi removido ao final para manter o repositorio no estado padrao.

## Comando usado para subir

```bash
docker compose -f infra/compose/docker-compose.remote-core-4.yml up -d --build
```

## Verificacao inicial

As quatro instancias responderam no endpoint `/health`.

Resultado observado:

```txt
api-a: UP/DEGRADED conforme disponibilidade de motorista
api-b: UP
api-c: UP
api-d: UP
```

O Core remoto tambem respondeu:

```json
{
  "status": "ok",
  "version": "0.4.0"
}
```

## Preparacao do teste

Para forcar a delegacao:

- `api-a` ficou sem motorista disponivel;
- `api-b`, `api-c` e `api-d` ficaram com motorista disponivel.

Estado esperado:

```txt
api-a / group-17a -> sem capacidade local
api-b / group-17b -> pode aceitar corrida
api-c / group-17c -> pode aceitar corrida
api-d / group-17d -> pode aceitar corrida
```

## Execucao

Foi criada uma corrida na `api-a`.

Resultado inicial na `api-a`:

```txt
status: DELEGATED_OUT
delegatedToService: core-pending
```

Isso mostra que a instancia originadora nao conseguiu atender localmente e enviou a corrida para delegacao via Core.

Depois do leilao, o Core escolheu a instancia:

```txt
group-17b
```

A corrida na `api-a` foi atualizada para:

```txt
delegatedToService: group-17b
coreRideUuid: 7f68a569-34f5-4405-ab7d-8a6e6b298eed
```

Na `api-b`, a corrida chegou como delegada de entrada:

```txt
delegatedFromService: group-17a
status: MATCHED
assignedDriver: Joao Motorista
```

## Saga validada

Na instancia vencedora (`api-b`), a corrida passou pelos estados:

```txt
MATCHED -> CONFIRMED -> IN_TRANSIT -> COMPLETED
```

Resultado final na `api-b`:

```txt
status: COMPLETED
motorista: AVAILABLE novamente
```

## IDs importantes do teste

```txt
Ride local na api-a:
842a16af-159c-4391-8edc-796113a65245

Ride UUID no Core / api-b:
7f68a569-34f5-4405-ab7d-8a6e6b298eed

Grupo originador:
group-17a

Grupo vencedor:
group-17b
```

## Evidencias funcionais

O teste comprovou:

- as quatro instancias do nosso servico subiram na mesma maquina;
- cada instancia teve identidade propria (`SERVICE_ID`);
- o Core remoto estava acessivel;
- a instancia sem motorista delegou a corrida;
- o Core recebeu a solicitacao e realizou o leilao;
- uma instancia parceira venceu o leilao;
- a vencedora recebeu a corrida por callback;
- a vencedora associou motorista;
- a saga foi concluida ate `COMPLETED`;
- o motorista voltou para `AVAILABLE` ao final.

## Conclusao

O teste manual validou a integracao distribuida entre nosso servico e o Core usando multiplas instancias. A `api-a` atuou como originadora sem frota disponivel, delegou a corrida para o Core, e o Core selecionou a `api-b` como vencedora. A `api-b` recebeu a corrida, associou motorista e concluiu a saga com sucesso.

Esse resultado demonstra funcionamento pratico de:

- delegacao entre servicos;
- leilao via Core;
- callbacks de integracao;
- saga de corrida;
- controle de motorista;
- execucao multi-instancia em ambiente distribuido.

## Observacao

Esse teste foi executado localmente. O compose de quatro instancias foi criado apenas como apoio de demonstracao e removido depois, para nao alterar o fluxo oficial do projeto sem alinhamento com o grupo.
