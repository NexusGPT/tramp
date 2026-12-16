import { Link, useParams, useSearchParams } from "react-router";
import { Button, Card, EmptyState, ErrorState, Icon, PageHead, Skeleton } from "../../components";
import { $api } from "../../api/query";
import { DocumentCard } from "./DocumentCard";
import { DetailsCard, LookedCard } from "./FactCards";
import { HeroCard } from "./HeroCard";
import { askPath } from "./paths";
import { useAddDocument } from "./useAddDocument";
import { initialsOf, type Movement, needsDocument, trailOf } from "./wording";
import "./payment.css";

function Actions({ m, onAdd, busy }: { m: Movement; onAdd: () => void; busy: boolean }) {
  if (!needsDocument(m)) return null;
  return (
    <>
      <Link className="tk-btn" data-variant="ghost" data-size="m" to={askPath(m.movementId)}>
        <Icon name="mail" size="s" />
        Ask the supplier
      </Link>
      <Button variant="primary" icon="upload" onClick={onAdd} disabled={busy}>
        Add document
      </Button>
    </>
  );
}

/** A card of grey lines while the payment loads: the page keeps its regions, never a blank. */
function Lines({ widths, className }: { widths: number[]; className?: string }) {
  return (
    <Card padded className={className}>
      <div className="pm-lines">
        {widths.map((w, i) => (
          <Skeleton key={i} width={w} />
        ))}
      </div>
    </Card>
  );
}

function Loading() {
  return (
    <div className="pm" data-surface="v1-payment-web" aria-busy="true" aria-label="Loading the payment">
      <div className="pm-lines">
        <Skeleton width={0.3} />
        <Skeleton width={0.2} />
      </div>
      <div className="pm-cols">
        <div>
          <Lines widths={[0.2, 0.35, 0.3]} />
          <Lines widths={[0.25, 0.6, 0.5]} />
          <Lines widths={[0.15, 0.4, 0.4, 0.4]} />
        </div>
        <div>
          <Lines widths={[0.3, 0.8, 0.6, 0.7, 0.5]} className="pm-doc" />
        </div>
      </div>
    </div>
  );
}

function Loaded({ m }: { m: Movement }) {
  const [search] = useSearchParams();
  const add = useAddDocument(m.movementId);
  const trail = trailOf(search.get("trail"), m.entity.name);
  return (
    <div className="pm" data-surface="v1-payment-web">
      <PageHead
        path={trail.map((label) => ({ label }))}
        title={m.counterparty}
        initials={initialsOf(m.counterparty)}
        meta={["Payment", m.entity.name, m.account.label]}
        actions={<Actions m={m} onAdd={add.open} busy={add.state.kind === "sending"} />}
      />
      <div className="pm-cols">
        <div>
          <HeroCard m={m} />
          <LookedCard m={m} />
          <DetailsCard m={m} />
        </div>
        <div>
          <DocumentCard m={m} add={add} />
        </div>
      </div>
    </div>
  );
}

/** Version 1's Payment on the web: one bank payment, why it is open, and where its document goes. */
export default function PaymentScreen() {
  const { movementId = "" } = useParams();
  const q = $api.useQuery("get", "/v1/movements/{movementId}", { params: { path: { movementId } } });
  if (q.isPending) return <Loading />;
  if (q.error?.error.code === "not_found") {
    // the step's 'on failure' cell: not_found, in neutral words (red is kept for late)
    return (
      <div className="pm" data-surface="v1-payment-web">
        <EmptyState
          title="This payment is not here"
          text="No payment of your companies has this link (not_found). It may belong to a company you do not see."
          visual={<Icon name="bank" />}
        />
      </div>
    );
  }
  if (q.error || !q.data) {
    return (
      <div className="pm" data-surface="v1-payment-web">
        <ErrorState
          title="The payment did not load"
          text={q.error?.error.message ?? "The service did not answer."}
          onRetry={() => void q.refetch()}
          retrying={q.isFetching}
        />
      </div>
    );
  }
  return <Loaded m={q.data} />;
}
