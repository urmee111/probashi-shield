import { ExternalLink } from 'lucide-react';
import results from '@/data/benchmark.json';
import { formatDate } from '@/format';
import { useI18n } from '@/i18n';
import { PageHeader } from '@/components/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// Every number comes from benchmark.json, which benchmark/run.js writes and a server test recomputes. None is typed here.
const FILES = 'https://github.com/urmee111/shottikina/tree/main/benchmark';
const KAGGLE = 'https://www.kaggle.com/code/nowshinanamikaurmee/shottikina-how-well-does-the-scam-check-work';
const percent = value => (value === null ? '—' : `${Math.round(value * 100)}%`);
const range = ([low, high]) => `${percent(low)}–${percent(high)}`;

function Block({ title, children }) {
  return (
    <Card>
      <CardHeader><CardTitle role="heading" aria-level={2}>{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function List({ keys, vars }) {
  const { t } = useI18n();
  return <ul className="list-disc space-y-2 pl-5">{keys.map(key => <li key={key}>{t(`method.${key}`, vars)}</li>)}</ul>;
}

export default function MethodPage() {
  const { t } = useI18n();
  // The headline is final2: written after the rules and the trained model were frozen, and measured once.
  const { final, final2: head, firstRun, seen } = results.scam;
  const { rules } = head;
  const papers = results.documents;
  const outside = results.emscad;
  const caught = item => `${item.tp}/${item.tp + item.fn}`;
  const alarms = item => `${item.fp}/${item.fp + item.tn}`;
  const ways = ['rulesV1', 'rules', 'gemini', 'hybrid'].filter(way => head[way]);
  const messages = {
    total: rules.total, scams: rules.tp + rules.fn, legit: rules.fp + rules.tn, caught: rules.tp, warned: rules.tp + rules.levels.scam.medium,
    missed: rules.levels.scam.low, alarms: rules.fp, careful: rules.levels.legit.medium,
  };
  const history = {
    first: caught(firstRun.round2), changed: caught(seen.round2), own: caught(seen.test), final: caught(final.rulesV1), v1: caught(final.rulesV1), v2: caught(final.rules), fresh: caught(rules), freshV1: caught(head.rulesV1), freshAlarms: `${rules.fp}/${rules.fp + rules.tn}`,
    smsBefore: `${results.bnsms.beforeChange.aboutWork.caught}/${results.bnsms.beforeChange.aboutWork.scams}`, smsAfter: caught(results.bnsms.aboutWork),
    // What the trained model alone adds: the same checks with only its sign removed.
    noModel: caught(results.scam.final2WithoutModel.rules), hybridNoModel: caught(results.scam.final2WithoutModel.hybrid), hybrid: caught(head.hybrid),
    hybridNoModelAlarms: alarms(results.scam.final2WithoutModel.hybrid), hybridAlarms: alarms(head.hybrid),
    careful: rules.levels.legit.medium, missed: rules.levels.scam.low, carefulBefore: results.cautionBefore.final2Rules.honestCareful, hybridCarefulBefore: results.cautionBefore.final2Hybrid.honestCareful, hybridCareful: head.hybrid.levels.legit.medium,
    missedBefore: results.cautionBefore.final2Rules.scamsNoWarning, hybridMissed: head.hybrid.levels.scam.low,
    smsCarefulBefore: `${results.cautionBefore.smsAll.honestCareful}/${results.cautionBefore.smsAll.honest}`, smsCareful: `${results.bnsms.all.levels.legit.medium}/${results.bnsms.all.fp + results.bnsms.all.tn}`,
    smsNoModel: caught(results.bnsms.withoutModel.aboutWork), smsAllNoModel: caught(results.bnsms.withoutModel.all), smsAll: caught(results.bnsms.all),
    smsAlarms: `${results.bnsms.aboutWork.fp}/${results.bnsms.aboutWork.fp + results.bnsms.aboutWork.tn}`,
    all: Object.values(results.messages).reduce((sum, count) => sum + count, 0),
  };

  return (
    <>
      <PageHeader title={t('method.title')} description={t('method.description')} />
      <div className="space-y-6">
        <p className="rounded-[18px] border border-gold/40 bg-gold/10 p-5 font-semibold">{t('method.notGovernment')}</p>

        <Block title={t('method.scamTitle')}>
          <p>{t('method.scamResult', messages)}</p>
          <p>{t('method.scamCareful', messages)}</p>
          <Table>
            <TableHeader>
              <TableRow>{['way', 'precision', 'recall', 'f1', 'alarms'].map(key => <TableHead key={key} className="whitespace-normal">{t(`method.col.${key}`)}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {ways.map(way => (
                <TableRow key={way}>
                  <TableCell className="min-w-36 font-semibold whitespace-normal">{t(`method.way.${way}`)}</TableCell>
                  <TableCell className="tabular-nums">{percent(head[way].precision)}</TableCell>
                  <TableCell className="tabular-nums">{percent(head[way].recall)} <span className="text-muted-foreground">({range(head[way].recallInterval)})</span></TableCell>
                  <TableCell className="tabular-nums">{head[way].f1.toFixed(2)}</TableCell>
                  <TableCell className="tabular-nums">{percent(head[way].falsePositiveRate)} <span className="text-muted-foreground">({range(head[way].falsePositiveInterval)})</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="text-muted-foreground">{t('method.columns', { n: rules.total })}</p>
        </Block>

        <Block title={t('method.howTitle')}>
          <List keys={['how1', 'how2', 'how3', 'how4', 'how5', 'how6', 'how7', 'how8', 'how9']} vars={history} />
        </Block>

        {papers?.extraction && (
          <Block title={t('method.paperTitle')}>
            <List keys={['paper1', 'paper2', 'paper3']} vars={{
              papers: papers.documents, cases: papers.cases, correct: papers.extraction.all.correct, printed: papers.extraction.all.printed,
              percent: percent(papers.extraction.all.accuracy), exact: papers.auditOnTypedFields.exact,
              end: papers.auditOnGeminiFields.exact, extra: papers.auditOnGeminiFields.falseFindings,
              lost: papers.auditOnGeminiFields.findingsExpected - papers.auditOnGeminiFields.findingsFound,
            }} />
          </Block>
        )}

        <Block title={t('method.limitsTitle')}>
          <List keys={['limit1', 'limit2', 'limit3', 'limit4', 'limit5', 'limit6']} vars={{
            total: outside.total.toLocaleString('en-US'), caught: outside.tp, scams: outside.tp + outside.fn, alarms: outside.fp.toLocaleString('en-US'), legit: (outside.fp + outside.tn).toLocaleString('en-US'),
          }} />
        </Block>

        <Block title={t('method.sourcesTitle')}>
          <List keys={['source1', 'source2', 'source3', 'source4', 'source5']} />
        </Block>

        <p className="text-sm text-muted-foreground">
          {t('method.measured', { date: formatDate(results.measuredOn), models: results.geminiModels.join(', ') })}{' '}
          <a className="inline-flex min-h-6 items-center gap-1 underline underline-offset-4" href={FILES} target="_blank" rel="noreferrer">{t('method.files')}<ExternalLink className="size-3.5" aria-hidden="true" /></a>{' · '}
          <a className="inline-flex min-h-6 items-center gap-1 underline underline-offset-4" href={KAGGLE} target="_blank" rel="noreferrer">{t('method.kaggle')}<ExternalLink className="size-3.5" aria-hidden="true" /></a>
        </p>
      </div>
    </>
  );
}
