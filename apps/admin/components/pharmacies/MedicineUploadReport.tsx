// What a sheet said, below the answer to its upload (founder 2026-12-26): what
// to look at first, then every mistake with its line and its column.
//
// Drawn in the browser by MedicineUploadTool, from the server's answer. It
// decides nothing and asks nothing: the words come in translated, and
// lib/medicineUploadView.ts says how each mistake reads.

import {
  commonProblems, dateNote, findingRow, listNote, noPriceNote, type MedicineUploadWords, type SheetPlace,
} from '../../lib/medicineUploadView';
import { type SheetReport } from '../../lib/medicineUploadTypes';
import Callout from '../ui/Callout';
import Icon from '../ui/Icon';
import { TableShell } from '../ui/Table';

/** More than this is work for the downloaded list, not for a page. */
const ROWS_SHOWN = 200;

interface MedicineUploadReportProps {
  report: SheetReport;
  place: SheetPlace;
  words: MedicineUploadWords;
  onDownload: () => void;
}

function Notes({ report, place, words }: Omit<MedicineUploadReportProps, 'onDownload'>) {
  const noPrice = noPriceNote(report, place, words);
  const dates = dateNote(report, words);
  const common = commonProblems(report, words);
  return (
    <>
      {noPrice === null ? null : <Callout tone="attention" title={noPrice.title}>{noPrice.text}</Callout>}
      {dates === null ? null : <Callout>{dates}</Callout>}
      {common.length === 0 ? null : (
        <div>
          <h3 className="text-small font-semibold">{words.commonTitle}</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-small">
            {common.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
      )}
    </>
  );
}

function Mistakes({ report, place, words, onDownload }: MedicineUploadReportProps) {
  const shown = report.findings.slice(0, ROWS_SHOWN);
  const note = listNote(report, shown.length, words);
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-small font-semibold">{words.listTitle}</h3>
        <button type="button" className="admin-button" data-variant="secondary" onClick={onDownload}>
          <Icon name="download" />
          {words.download}
        </button>
      </div>
      <TableShell label={words.listTitle}>
        <thead>
          <tr>
            <th scope="col">{words.lineHeading}</th>
            <th scope="col">{words.columnHeading}</th>
            <th scope="col">{words.writtenHeading}</th>
            <th scope="col">{words.problemHeading}</th>
            <th scope="col">{words.storedHeadings[place]}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((finding, index) => {
            const row = findingRow(finding, words);
            return (
              // One cell can have two mistakes, and the list never changes order.
              <tr key={index}>
                <th scope="row">{row.line}</th>
                <td className="admin-nowrap">{row.letter === '' ? row.column : row.letter + ' · ' + row.column}</td>
                <td className="break-words">{row.written}</td>
                <td>{row.problem}</td>
                <td className={row.isMoney ? 'admin-nowrap font-mono' : 'break-words'}>{row.stored}</td>
              </tr>
            );
          })}
        </tbody>
      </TableShell>
      {note === null ? null : <p className="text-small text-midGray">{note}</p>}
    </div>
  );
}

export default function MedicineUploadReport(props: MedicineUploadReportProps) {
  return (
    <>
      <Notes report={props.report} place={props.place} words={props.words} />
      {props.report.findings.length === 0 ? null : <Mistakes {...props} />}
    </>
  );
}
