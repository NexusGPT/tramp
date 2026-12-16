import { Card, CardHead, Icon } from "../../components";
import type { CheckWords, DetailRow, RowVerdict } from "./check-words";

const VERDICT_WORDS: Record<RowVerdict, string> = { match: "fits", differ: "differs", missing: "not found on the document" };

function VerdictMark({ verdict }: { verdict: RowVerdict }) {
  return (
    <span className="cd-mark" data-verdict={verdict}>
      <Icon name={verdict === "match" ? "check" : verdict === "differ" ? "diff" : "fileq"} size="s" />
      <span className="tk-sr-only">{VERDICT_WORDS[verdict]}</span>
    </span>
  );
}

function Row({ row }: { row: DetailRow }) {
  return (
    <tr className="cd-row" data-verdict={row.verdict} data-detail={row.key}>
      <td className="cd-cell-mark">
        <VerdictMark verdict={row.verdict} />
      </td>
      <th scope="row" className="cd-cell-label">
        {row.label}
      </th>
      <td className="cd-cell-doc">{row.onDocument}</td>
      <td className="cd-cell-pay">{row.onPayment}</td>
    </tr>
  );
}

/** The four details, the document's value beside the payment's, each with its verdict (hand-ops.js .t4 .r4). */
export function DetailTable({ words }: { words: CheckWords }) {
  const noun = words.noun;
  return (
    <Card className="cd-details" aria-labelledby="cd-details-title">
      <CardHead id="cd-details-title" title="Check the document" aside={`tramp compared the ${noun} with the payment`} />
      <table className="cd-table">
        <thead>
          <tr>
            <th scope="col" className="cd-cell-mark">
              <span className="tk-sr-only">Verdict</span>
            </th>
            <th scope="col">Detail</th>
            <th scope="col">
              <span className="cd-th">
                <Icon name="doc" size="xs" />
                On the {noun}
              </span>
            </th>
            <th scope="col">
              <span className="cd-th">
                <Icon name="bank" size="xs" />
                On the payment
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {words.rows.map((r) => (
            <Row key={r.key} row={r} />
          ))}
        </tbody>
      </table>
    </Card>
  );
}
