import { rankItem } from '@tanstack/match-sorter-utils';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type FilterFn,
} from '@tanstack/react-table';
import { useMemo, useState } from 'react';
import { ROSTER_LABELS, type Member } from '../../types';
import Select from '../ui/Select';
import styles from './MembersTable.module.css';

const memberName = (member: Member) => `${member.firstName} ${member.lastName}`;
const directoryRosterLabels = {
  ...ROSTER_LABELS,
  board: 'Current Board',
  conflict: 'Membership conflict',
};
const rosterLabel = ({ roster }: Member) =>
  directoryRosterLabels[roster ?? 'conflict'];
const rosterOptions = [
  { value: '', label: 'All rosters' },
  ...Object.values(directoryRosterLabels).map((label) => ({
    value: label,
    label,
  })),
];
const noTeam = 'no-team';
const teamOptionValue = (team: string) => `team:${team}`;
const displayTeams = ({ team, teams }: Member) => (team ? [team] : teams);
const teamLabel = (member: Member) =>
  member.roster === 'board' || member.roster === 'conflict'
    ? displayTeams(member).join(', ')
    : null;
const positionLabel = ({ roster, position }: Member) =>
  roster === 'retired'
    ? null
    : position === 'Board'
      ? 'Board Member'
      : position;

const columns: ColumnDef<Member>[] = [
  { id: 'member', header: 'Member', accessorFn: memberName },
  { id: 'roster', header: 'Roster', accessorFn: rosterLabel },
  {
    id: 'teamPosition',
    header: 'Team / Position',
    accessorFn: (member) =>
      [teamLabel(member), positionLabel(member)].filter(Boolean).join(' '),
  },
  {
    id: 'contact',
    header: 'Contact',
    accessorFn: ({ email, acmEmail }) =>
      [email, acmEmail].filter(Boolean).join(' '),
  },
  {
    id: 'graduationYear',
    header: 'Graduation',
    accessorFn: ({ graduationYear }) => graduationYear ?? undefined,
    sortingFn: 'basic',
    sortUndefined: 'last',
  },
  { accessorKey: 'githubUsername', header: 'GitHub' },
  { accessorKey: 'discordUsername', header: 'Discord username' },
  { id: 'actions', header: 'Actions' },
  {
    id: 'memberSearch',
    accessorFn: (member) => [
      memberName(member),
      member.workspaceUserId,
      member.orgUnitPath ?? '',
      member.roster ?? '',
      rosterLabel(member),
      ...member.rosters.flatMap((roster) => [roster, ROSTER_LABELS[roster]]),
      ...member.teams,
      member.team ?? '',
      member.position ?? '',
      positionLabel(member) ?? '',
      member.email ?? '',
      member.acmEmail,
      String(member.graduationYear ?? ''),
      member.githubUsername ?? '',
      member.discordUsername ?? '',
    ],
    enableSorting: false,
  },
];

const fuzzyMemberFilter: FilterFn<Member> = (
  row,
  columnId,
  terms: string[],
) => {
  const fields = row.getValue<string[]>(columnId);
  return terms.every(
    (term) =>
      rankItem(fields, term, { accessors: [(values) => values] }).passed,
  );
};
fuzzyMemberFilter.resolveFilterValue = (query: string) => query.split(/\s+/);

function MembersTable({
  members,
  isLoading,
  busy,
  onEdit,
  onResync,
  onDelete,
}: {
  members: Member[];
  isLoading: boolean;
  busy: boolean;
  onEdit: (member: Member, origin: HTMLElement | null) => void;
  onResync: (memberId: string, origin: HTMLElement) => void;
  onDelete: (member: Member, origin: HTMLElement) => void;
}) {
  const [search, setSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState('Current Board');
  const [teamFilter, setTeamFilter] = useState('');
  const teamOptions = useMemo(
    () => [
      { value: '', label: 'All teams' },
      ...[...new Set(members.flatMap(displayTeams))]
        .sort((a, b) => a.localeCompare(b))
        .map((team) => ({ value: teamOptionValue(team), label: team })),
      { value: noTeam, label: 'No team' },
    ],
    [members],
  );
  if (!teamOptions.some(({ value }) => value === teamFilter)) {
    setTeamFilter('');
  }
  const filteredMembers = useMemo(
    () =>
      !rosterFilter && !teamFilter
        ? members
        : members.filter(
            (member) =>
              (!rosterFilter || rosterLabel(member) === rosterFilter) &&
              (!teamFilter ||
                (teamFilter === noTeam
                  ? displayTeams(member).length === 0
                  : displayTeams(member).some(
                      (team) => teamOptionValue(team) === teamFilter,
                    ))),
          ),
    [members, rosterFilter, teamFilter],
  );
  const query = search.trim();
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    columns,
    data: filteredMembers,
    defaultColumn: { sortingFn: 'text', sortDescFirst: false },
    enableMultiSort: false,
    getRowId: (member) => member.workspaceUserId,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    globalFilterFn: fuzzyMemberFilter,
    getColumnCanGlobalFilter: (column) => column.id === 'memberSearch',
    initialState: { columnVisibility: { memberSearch: false } },
    state: { globalFilter: query },
  });
  const rows = table.getRowModel().rows;
  const emptyMessage =
    !isLoading && rows.length === 0 ? 'No members found' : '';

  return (
    <section className="panel">
      <div className={styles.tableHeader}>
        <h2 id="member-directory-title">Member directory</h2>
        <div className={styles.tableHeaderActions}>
          <input
            type="search"
            aria-label="Search members"
            placeholder="Search members"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            label="Filter by roster"
            value={rosterFilter}
            options={rosterOptions}
            onChange={setRosterFilter}
          />
          <Select
            label="Filter by team"
            value={teamFilter}
            options={teamOptions}
            onChange={setTeamFilter}
          />
        </div>
      </div>

      <div className="visuallyHidden" role="status">
        {emptyMessage}
      </div>
      {isLoading ? (
        <p>Loading members...</p>
      ) : (
        <div
          className={styles.tableWrap}
          role="region"
          aria-labelledby="member-directory-title"
          tabIndex={0}
        >
          <table>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const { column } = header;
                    const sorted = column.getIsSorted();
                    const label = flexRender(
                      column.columnDef.header,
                      header.getContext(),
                    );
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={
                          sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : undefined
                        }
                      >
                        {column.getCanSort() ? (
                          <button
                            type="button"
                            className={styles.tableSort}
                            onClick={column.getToggleSortingHandler()}
                          >
                            {label}{' '}
                            <span aria-hidden="true">
                              {sorted === 'asc'
                                ? '↑'
                                : sorted === 'desc'
                                  ? '↓'
                                  : '↕'}
                            </span>
                          </button>
                        ) : (
                          label
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {emptyMessage && (
                <tr aria-hidden="true">
                  <td colSpan={table.getVisibleLeafColumns().length}>
                    <p>{emptyMessage}</p>
                  </td>
                </tr>
              )}
              {rows.map(({ id, original: member }) => (
                <tr key={id}>
                  <th scope="row">{memberName(member)}</th>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {rosterLabel(member)}
                  </td>
                  <td className={styles.tableRole}>
                    {teamLabel(member) !== null && (
                      <div>{teamLabel(member) || 'No team assigned'}</div>
                    )}
                    <div className={styles.tableSecondary}>
                      {positionLabel(member) || '—'}
                    </div>
                  </td>
                  <td className={styles.tableContact}>
                    <div>
                      <span className={styles.tableLabel}>Personal:</span>{' '}
                      {member.email ?? '—'}
                    </div>
                    <div className={styles.tableSecondary}>
                      <span className={styles.tableLabel}>ACM:</span>{' '}
                      {member.acmEmail ?? '—'}
                    </div>
                  </td>
                  <td>{member.graduationYear ?? '—'}</td>
                  <td className={styles.tableGithub}>
                    {member.githubUsername ?? '—'}
                  </td>
                  <td className={styles.tableDiscord}>
                    {member.discordUsername ?? '—'}
                  </td>
                  <td>
                    <div className={styles.actionRow}>
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Edit ${member.firstName} ${member.lastName}`}
                        onClick={(event) => onEdit(member, event.currentTarget)}
                        disabled={busy}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Resync ${member.firstName} ${member.lastName}`}
                        onClick={(event) =>
                          onResync(member.workspaceUserId, event.currentTarget)
                        }
                        disabled={
                          busy || !member.roster || member.roster === 'conflict'
                        }
                      >
                        Resync
                      </button>
                      <button
                        type="button"
                        className="danger"
                        aria-label={`Review Workspace account deletion for ${member.firstName} ${member.lastName}`}
                        onClick={(event) =>
                          void onDelete(member, event.currentTarget)
                        }
                        disabled={busy || member.roster === 'conflict'}
                      >
                        Delete account
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default MembersTable;
