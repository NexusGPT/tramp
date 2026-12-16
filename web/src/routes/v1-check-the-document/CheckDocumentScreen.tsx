import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Button, EmptyState, ErrorState, PageHead, SideLayout, Skeleton } from "../../components";
import { ActionDock, type DockState } from "./ActionDock";
import { checkWords, dayLong, type CheckAnswer, type Movement } from "./check-words";
import { errorWords, isNotFound, nextLine } from "./dock-words";
import { DetailTable } from "./DetailTable";
import { DocumentPane } from "./DocumentPane";
import { fileToUpload } from "./file-to-upload";
import { HeroCard } from "./HeroCard";
import { useAddDocument, useCheckDocument, useMatchAndClose } from "./use-check-document";
import "./check-document.css";

/**
 * Check the document (version 1, on the web): the four details of one document beside its payment, and Match and
 * close. Drawn in mockups/journeys/hand-ops.js `v1-check-the-document-web`; reached from the payment after an upload,
 * and from the browser extension (EXT-1.3). Address: /payments/:movementId/documents/:documentId.
 */
export default function CheckDocumentScreen() {
  const { movementId = "", documentId = "" } = useParams();
  const { check, movement } = useCheckDocument(movementId, documentId);

  if (check.isPending) return <Loading />;
  if (check.isError && isNotFound(check.error)) return <NotOnPayment movementId={movementId} />;
  if (check.isError)
    return (
      <div className="cd-screen" data-surface="v1-check-the-document-web" data-state="error">
        <ErrorState title="This document does not open" text={errorWords(check.error)} onRetry={() => void check.refetch()} retrying={check.isRefetching} />
      </div>
    );
  return <Loaded movementId={movementId} documentId={documentId} answer={check.data} movement={movement.data} />;
}

/** The address names a document this payment does not hold (replaced by a new capture, or a wrong link). */
function NotOnPayment({ movementId }: { movementId: string }) {
  const navigate = useNavigate();
  return (
    <div className="cd-screen" data-surface="v1-check-the-document-web" data-state="empty">
      <EmptyState
        title="This document is not on this payment"
        text="It may have been replaced by a new capture. The payment shows the documents it holds."
        action={
          <Button variant="primary" onClick={() => navigate(`/payments/${movementId}`)}>
            Open the payment
          </Button>
        }
      />
    </div>
  );
}

function Loading() {
  return (
    <div className="cd-screen" data-surface="v1-check-the-document-web" data-state="loading" aria-busy="true">
      <SideLayout
        width="doc"
        main={
          <>
            <Skeleton width={320} />
            <Skeleton kind="block" />
            <Skeleton kind="block" />
          </>
        }
        side={<div className="cd-docpane" aria-hidden="true" />}
      />
    </div>
  );
}

interface LoadedProps {
  movementId: string;
  documentId: string;
  answer: CheckAnswer;
  movement: Movement | undefined;
}

function Loaded({ movementId, documentId, answer, movement }: LoadedProps) {
  const navigate = useNavigate();
  const match = useMatchAndClose();
  const add = useAddDocument();
  const [captureWords, setCaptureWords] = useState<string | null>(null);
  const words = checkWords(answer, movement);
  const paidOn = movement?.expected.paidOn ?? answer.check.details.date.onPayment;
  const alreadyMatched = movement?.state === "matched" && movement.matchedDocument?.id === documentId;
  const matched = match.isSuccess || alreadyMatched;

  const dock: DockState = matched
    ? { kind: "matched", next: match.data ? nextLine(match.data.next) : null }
    : match.isPending
      ? { kind: "matching" }
      : match.isError
        ? { kind: "failed", words: errorWords(match.error) }
        : { kind: "ready" };

  const onMatch = () => {
    if (match.isPending) return;
    match.mutate({ params: { path: { movementId } }, body: { documentId, acceptDifferences: [] } });
  };

  const onCapture = async (file: File) => {
    setCaptureWords(null);
    const picked = await fileToUpload(file);
    if (!picked.ok) return setCaptureWords(picked.words);
    add.mutate(
      { params: { path: { movementId } }, body: { source: "upload", file: picked.file } },
      {
        onSuccess: (r) => navigate(`/payments/${movementId}/documents/${r.document.id}`, { replace: true }),
        onError: (e) => setCaptureWords(errorWords(e)),
      },
    );
  };

  const paneTitle = words.noun === "invoice" ? "Invoice" : "Receipt";
  return (
    <div className="cd-screen" data-surface="v1-check-the-document-web" data-state={matched ? "matched" : words.verdict}>
      <SideLayout
        width="doc"
        main={
          <>
            <PageHead
              path={[
                { label: "Payments", onSelect: () => navigate("/payments") },
                { label: movement?.entity.name ?? "Payment", onSelect: () => navigate(`/payments/${movementId}`) },
              ]}
              title={words.supplier}
              initials={words.initials}
              meta={words.meta}
            />
            <HeroCard words={words} paidDay={paidOn ? dayLong(paidOn) : null} matched={matched} />
            <DetailTable words={words} />
          </>
        }
        side={<DocumentPane file={answer.document.file} title={paneTitle} />}
      />
      <ActionDock
        verdict={words.verdict}
        noun={words.noun}
        state={dock}
        capturing={add.isPending}
        captureWords={captureWords}
        onMatch={onMatch}
        onCapture={(f) => void onCapture(f)}
      />
    </div>
  );
}
