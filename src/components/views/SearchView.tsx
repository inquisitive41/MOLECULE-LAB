import { useMemo, useState } from 'react';
import { Check, Database, Download, Loader2, Plus, Search as SearchIcon, ShieldAlert, Upload } from 'lucide-react';
import {
  buildMoleculeRecord,
  butinaCluster,
  exportMoleculesCsv,
  exportSdf,
  genId,
  parseCsvMolecules,
  parseSdf,
  tanimotoSimilarity,
} from '../../../shared/chemEngine.ts';
import type { Language, MoleculeRecord, ProjectRecord, SearchProfile } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import { Molecule2D } from '../Molecule2D.tsx';
import { GlassTabBar } from '../glass/LiquidGlass.tsx';

interface SearchViewProps {
  project: ProjectRecord;
  language: Language;
  dark: boolean;
  onSelectMolecule: (id: string) => void;
  onAddMolecules: (mols: MoleculeRecord[]) => void;
  onSaveProfile: (profile: SearchProfile) => void;
}

export function SearchView({
  project,
  language,
  dark,
  onSelectMolecule,
  onAddMolecules,
  onSaveProfile,
}: SearchViewProps) {
  const t = TRANSLATIONS[language];
  const [tab, setTab] = useState<'local' | 'pubchem' | 'chembl' | 'import'>('local');

  // Local filter state
  const [query, setQuery] = useState('');
  const [mwMin, setMwMin] = useState('');
  const [mwMax, setMwMax] = useState('');
  const [logPMin, setLogPMin] = useState('');
  const [logPMax, setLogPMax] = useState('');
  const [tpsaMax, setTpsaMax] = useState('');
  const [hbdMax, setHbdMax] = useState('');
  const [hbaMax, setHbaMax] = useState('');
  const [profileName, setProfileName] = useState('');
  const [simRefId, setSimRefId] = useState('');
  const [simMin, setSimMin] = useState(0.45);
  const [clusterEnabled, setClusterEnabled] = useState(false);
  const [clusterThreshold, setClusterThreshold] = useState(0.6);
  const [centroidsOnly, setCentroidsOnly] = useState(false);

  // External API state
  const [apiQuery, setApiQuery] = useState('ibuprofen');
  const [apiMode, setApiMode] = useState<'name' | 'smiles' | 'formula' | 'cid'>('name');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiError, setApiError] = useState('');
  const [apiResults, setApiResults] = useState<MoleculeRecord[]>([]);
  const [apiSource, setApiSource] = useState('');
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  // Import state
  const [importText, setImportText] = useState('');
  const [importSummary, setImportSummary] = useState('');

  const simRefMol = useMemo(
    () => (simRefId ? project.molecules.find((m) => m.id === simRefId) ?? null : null),
    [simRefId, project.molecules],
  );

  const clustering = useMemo(() => {
    if (!clusterEnabled || project.molecules.length === 0) return null;
    return butinaCluster(project.molecules, clusterThreshold);
  }, [clusterEnabled, clusterThreshold, project.molecules]);

  const filteredLocal = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = project.molecules.filter((m) => {
      if (q && !`${m.name} ${m.formula} ${m.smiles} ${m.id} ${(m.tags ?? []).join(' ')}`.toLowerCase().includes(q)) return false;
      if (mwMin && m.molecularWeight < Number(mwMin)) return false;
      if (mwMax && m.molecularWeight > Number(mwMax)) return false;
      if (logPMin && m.logP < Number(logPMin)) return false;
      if (logPMax && m.logP > Number(logPMax)) return false;
      if (tpsaMax && m.tpsa > Number(tpsaMax)) return false;
      if (hbdMax && m.hbd > Number(hbdMax)) return false;
      if (hbaMax && m.hba > Number(hbaMax)) return false;
      if (simRefMol) {
        const sim = tanimotoSimilarity(simRefMol.fingerprint, m.fingerprint);
        if (sim < simMin) return false;
      }
      if (clustering && centroidsOnly) {
        const info = clustering.moleculeToCluster.get(m.id);
        if (!info?.isCentroid) return false;
      }
      return true;
    });
    if (simRefMol) {
      return [...list].sort(
        (a, b) =>
          tanimotoSimilarity(simRefMol.fingerprint, b.fingerprint) -
          tanimotoSimilarity(simRefMol.fingerprint, a.fingerprint),
      );
    }
    return list;
  }, [project.molecules, query, mwMin, mwMax, logPMin, logPMax, tpsaMax, hbdMax, hbaMax, simRefMol, simMin, clustering, centroidsOnly]);

  const applyProfile = (p: SearchProfile) => {
    setQuery(p.filters.query ?? '');
    setMwMin(p.filters.mwMin !== undefined ? String(p.filters.mwMin) : '');
    setMwMax(p.filters.mwMax !== undefined ? String(p.filters.mwMax) : '');
    setLogPMin(p.filters.logPMin !== undefined ? String(p.filters.logPMin) : '');
    setLogPMax(p.filters.logPMax !== undefined ? String(p.filters.logPMax) : '');
    setTpsaMax(p.filters.tpsaMax !== undefined ? String(p.filters.tpsaMax) : '');
    setHbdMax(p.filters.hbdMax !== undefined ? String(p.filters.hbdMax) : '');
    setHbaMax(p.filters.hbaMax !== undefined ? String(p.filters.hbaMax) : '');
  };

  const handleSaveProfile = () => {
    if (!profileName.trim()) return;
    onSaveProfile({
      id: genId('SP'),
      name: profileName.trim(),
      filters: {
        query: query || undefined,
        mwMin: mwMin ? Number(mwMin) : undefined,
        mwMax: mwMax ? Number(mwMax) : undefined,
        logPMin: logPMin ? Number(logPMin) : undefined,
        logPMax: logPMax ? Number(logPMax) : undefined,
        tpsaMax: tpsaMax ? Number(tpsaMax) : undefined,
        hbdMax: hbdMax ? Number(hbdMax) : undefined,
        hbaMax: hbaMax ? Number(hbaMax) : undefined,
      },
    });
    setProfileName('');
  };

  const runExternalSearch = async (source: 'pubchem' | 'chembl') => {
    if (!apiQuery.trim()) return;
    setApiLoading(true);
    setApiError('');
    setApiResults([]);
    setApiSource('');
    try {
      const url =
        source === 'pubchem'
          ? `/api/v1/pubchem/search?q=${encodeURIComponent(apiQuery.trim())}&mode=${apiMode}`
          : `/api/v1/chembl/search?q=${encodeURIComponent(apiQuery.trim())}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        setApiError(data.error || `HTTP ${res.status}`);
      } else {
        setApiResults(data.results ?? []);
        setApiSource(`${data.source}${data.cached ? ' (cached)' : ''}`);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setApiLoading(false);
    }
  };

  const isDuplicateMolecule = (mol: MoleculeRecord) =>
    project.molecules.some(
      (pm) =>
        pm.id === mol.id ||
        (mol.inchiKey && pm.inchiKey && pm.inchiKey === mol.inchiKey) ||
        (mol.canonicalSmiles && pm.canonicalSmiles && pm.canonicalSmiles === mol.canonicalSmiles),
    );

  const handleAddExternal = (mol: MoleculeRecord) => {
    if (mol.toxicity.isBlocked || isDuplicateMolecule(mol)) return;
    onAddMolecules([mol]);
    setAddedIds((prev) => new Set(prev).add(mol.id));
  };

  const downloadBlob = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportFilteredCsv = () => {
    if (filteredLocal.length === 0) return;
    const csv = exportMoleculesCsv(filteredLocal, (m) => {
      const extras: Record<string, string | number | undefined> = {};
      if (clustering) {
        const info = clustering.moleculeToCluster.get(m.id);
        extras.Butina_Cluster = info ? `C${info.clusterId}${info.isCentroid ? '*' : ''}` : '';
        extras.Sim_To_Centroid = info ? info.similarityToCentroid : '';
      }
      if (simRefMol) {
        extras.Tanimoto_To_Ref = Number(tanimotoSimilarity(simRefMol.fingerprint, m.fingerprint).toFixed(3));
      }
      return extras;
    });
    downloadBlob(`${project.id}_filtered.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportFilteredSdf = () => {
    const safe = filteredLocal.filter((m) => !m.toxicity.isBlocked);
    if (safe.length === 0) return;
    downloadBlob(`${project.id}_filtered.sdf`, exportSdf(safe), 'chemical/x-mdl-sdfile');
  };

  const handleExportFilteredJson = () => {
    if (filteredLocal.length === 0) return;
    downloadBlob(
      `${project.id}_filtered.json`,
      JSON.stringify(
        filteredLocal.map((m) => ({
          ...m,
          butinaCluster: clustering?.moleculeToCluster.get(m.id) ?? undefined,
          tanimotoToRef: simRefMol
            ? Number(tanimotoSimilarity(simRefMol.fingerprint, m.fingerprint).toFixed(3))
            : undefined,
        })),
        null,
        2,
      ),
      'application/json',
    );
  };

  const handleImportParse = () => {
    const raw = importText.trim();
    if (!raw) return;
    const imported: MoleculeRecord[] = [];
    const seenKeys = new Set(
      project.molecules.map((m) => m.inchiKey || m.canonicalSmiles || m.smiles).filter(Boolean),
    );
    let blocked = 0;
    let duplicates = 0;
    let failed = 0;
    let invalidValence = 0;

    const pushIfValid = (rec: MoleculeRecord) => {
      if (rec.toxicity.isBlocked) {
        blocked += 1;
        return;
      }
      if (!rec.stability.isValenceValid) {
        invalidValence += 1;
      }
      const key = rec.inchiKey || rec.canonicalSmiles || rec.smiles;
      if (key && seenKeys.has(key)) {
        duplicates += 1;
        return;
      }
      if (key) seenKeys.add(key);
      imported.push(rec);
    };

    if (/\bV2000\b/.test(raw) || raw.includes('M  END')) {
      const parsed = parseSdf(raw);
      failed += parsed.errors;
      for (const item of parsed.records) {
        try {
          const rawTags = item.props.TAGS || item.props.Tags || '';
          const tags = rawTags
            ? rawTags.split(/[|;,]+/).map((s) => s.trim()).filter(Boolean).slice(0, 8)
            : undefined;
          const rec = buildMoleculeRecord({
            name: item.title,
            graph: item.graph,
            tags,
            provenance: {
              source: 'user_import',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          });
          pushIfValid(rec);
        } catch {
          failed += 1;
        }
      }
    } else {
      const parsed = parseCsvMolecules(raw);
      failed += parsed.errors;
      for (const row of parsed.rows) {
        try {
          const rec = buildMoleculeRecord({
            name: row.name,
            smiles: row.smiles,
            tags: row.tags,
            provenance: {
              source: 'user_import',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          });
          pushIfValid(rec);
        } catch {
          failed += 1;
        }
      }
    }

    if (imported.length > 0) onAddMolecules(imported);
    setImportSummary(
      language === 'ru'
        ? `Импортировано: ${imported.length} · Дубликаты: ${duplicates} · Заблокировано безопасностью: ${blocked} · Ошибок разбора: ${failed}${invalidValence > 0 ? ` · Предупреждений валентности: ${invalidValence}` : ''}`
        : `Imported: ${imported.length} · Duplicates: ${duplicates} · Safety-blocked: ${blocked} · Parse errors: ${failed}${invalidValence > 0 ? ` · Valence warnings: ${invalidValence}` : ''}`,
    );
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImportText(String(reader.result ?? ''));
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.search.title}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.search.subtitle}</p>
      </div>

      {/* Mode Tabs */}
      <GlassTabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'local', label: t.search.localTab },
          { id: 'pubchem', label: t.search.pubchemTab },
          { id: 'chembl', label: t.search.chemblTab },
          { id: 'import', label: t.search.importTab },
        ]}
      />

      {/* LOCAL SEARCH */}
      {tab === 'local' && (
        <div className="flex flex-col gap-4">
          <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              <div className="col-span-2">
                <label className="text-[11px] text-slate-500 block mb-1">{t.common.search}</label>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search.queryPlaceholder} className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">MW min</label>
                <input type="number" value={mwMin} onChange={(e) => setMwMin(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">MW max</label>
                <input type="number" value={mwMax} onChange={(e) => setMwMax(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">LogP min</label>
                <input type="number" step="0.1" value={logPMin} onChange={(e) => setLogPMin(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">LogP max</label>
                <input type="number" step="0.1" value={logPMax} onChange={(e) => setLogPMax(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">TPSA max</label>
                <input type="number" value={tpsaMax} onChange={(e) => setTpsaMax(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">HBD max</label>
                <input type="number" value={hbdMax} onChange={(e) => setHbdMax(e.target.value)} className="w-full px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500">{t.search.savedProfiles}:</span>
                {project.searchProfiles.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => applyProfile(p)}
                    className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:border-teal-500 text-slate-700 dark:text-slate-300"
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={t.search.saveProfile}
                  className="px-2 py-1 text-[11px] rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 w-36"
                />
                <button onClick={handleSaveProfile} className="px-2.5 py-1 text-[11px] font-medium rounded bg-slate-800 dark:bg-slate-700 text-white">
                  {t.common.save}
                </button>
                <button
                  onClick={() => {
                    setQuery(''); setMwMin(''); setMwMax(''); setLogPMin(''); setLogPMax(''); setTpsaMax(''); setHbdMax(''); setHbaMax(''); setSimRefId(''); setCentroidsOnly(false);
                  }}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  {t.common.reset}
                </button>
              </div>
            </div>
            {/* Tanimoto Similarity & Butina Diversity Clustering */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-500">
                  {language === 'ru' ? 'Tanimoto к эталону:' : 'Tanimoto ref:'}
                </span>
                <select
                  value={simRefId}
                  onChange={(e) => setSimRefId(e.target.value)}
                  className="px-2 py-1 text-[11px] rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
                >
                  <option value="">{language === 'ru' ? '— выключено —' : '— off —'}</option>
                  {project.molecules.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
                {simRefId && (
                  <label className="flex items-center gap-1.5 font-mono text-[11px]">
                    ≥ {simMin.toFixed(2)}
                    <input
                      type="range"
                      min={0.15}
                      max={0.95}
                      step={0.05}
                      value={simMin}
                      onChange={(e) => setSimMin(Number(e.target.value))}
                      className="w-20 accent-teal-600"
                    />
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                  <input
                    type="checkbox"
                    checked={clusterEnabled}
                    onChange={(e) => setClusterEnabled(e.target.checked)}
                    className="accent-teal-600"
                  />
                  {language === 'ru' ? 'Кластеризация Butina' : 'Butina Clustering'}
                </label>
                {clusterEnabled && (
                  <>
                    <label className="flex items-center gap-1.5 font-mono text-[11px]">
                      τ={clusterThreshold.toFixed(2)}
                      <input
                        type="range"
                        min={0.3}
                        max={0.9}
                        step={0.05}
                        value={clusterThreshold}
                        onChange={(e) => setClusterThreshold(Number(e.target.value))}
                        className="w-20 accent-teal-600"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={centroidsOnly}
                        onChange={(e) => setCentroidsOnly(e.target.checked)}
                        className="accent-teal-600"
                      />
                      {language === 'ru'
                        ? `Только центроиды (${clustering?.clusters.length ?? 0})`
                        : `Centroids only (${clustering?.clusters.length ?? 0})`}
                    </label>
                  </>
                )}
              </div>
            </div>
            {/* Quick Export of Filtered Results / Clusters */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
              <span className="font-mono text-slate-500">
                {language === 'ru'
                  ? `Найдено: ${filteredLocal.length} из ${project.molecules.length}`
                  : `Showing ${filteredLocal.length} of ${project.molecules.length}`}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={handleExportFilteredCsv}
                  disabled={filteredLocal.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:border-teal-500/50 disabled:opacity-40"
                >
                  <Download className="w-3 h-3" /> CSV
                </button>
                <button
                  onClick={handleExportFilteredSdf}
                  disabled={filteredLocal.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:border-teal-500/50 disabled:opacity-40"
                >
                  <Download className="w-3 h-3" /> SDF
                </button>
                <button
                  onClick={handleExportFilteredJson}
                  disabled={filteredLocal.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:border-teal-500/50 disabled:opacity-40"
                >
                  <Download className="w-3 h-3" /> JSON
                </button>
              </div>
            </div>
          </div>

          {/* Results Table */}
          <div className="rounded-2xl glass-panel overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                  <th className="px-3">2D</th>
                  <th className="px-3">{language === 'ru' ? 'Название / Формула' : 'Name / Formula'}</th>
                  <th className="px-3 text-right">MW</th>
                  <th className="px-3 text-right">LogP</th>
                  <th className="px-3 text-right">TPSA</th>
                  <th className="px-3 text-right">HBD/HBA</th>
                  <th className="px-3 text-right">QED</th>
                  <th className="px-3">{t.common.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredLocal.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => onSelectMolecule(m.id)}
                    className="density-row cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="px-3 w-24">
                      <Molecule2D graph={m.graph} width={78} height={46} showAtomLabels={false} dark={dark} />
                    </td>
                    <td className="px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                        <span>{m.name}</span>
                        {clustering && (() => {
                          const info = clustering.moleculeToCluster.get(m.id);
                          if (!info) return null;
                          return (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-teal-600/15 text-teal-600 dark:text-teal-300">
                              C{info.clusterId}{info.isCentroid ? '★' : ''}
                            </span>
                          );
                        })()}
                        {simRefMol && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-600 dark:text-sky-300">
                            Tc {tanimotoSimilarity(simRefMol.fingerprint, m.fingerprint).toFixed(2)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">{m.formula} · {m.provenance.source}</div>
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums">{m.molecularWeight.toFixed(2)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{m.logP.toFixed(2)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{m.tpsa.toFixed(1)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{m.hbd}/{m.hba}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{m.qedEstimate.toFixed(3)}</td>
                    <td className="px-3 text-[11px] font-mono">
                      {m.toxicity.isBlocked ? (
                        <span className="text-rose-500">Blocked</span>
                      ) : !m.stability.isValenceValid ? (
                        <span className="text-rose-500">Valence err</span>
                      ) : m.toxicity.overallStatus === 'high_alert' ? (
                        <span className="text-amber-500">High alert</span>
                      ) : (
                        <span className="text-teal-600 dark:text-teal-400">Valid</span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredLocal.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      {t.common.noData}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EXTERNAL PUBCHEM / CHEMBL */}
      {(tab === 'pubchem' || tab === 'chembl') && (
        <div className="flex flex-col gap-4">
          <div className="density-pad rounded-2xl glass-panel flex flex-wrap items-end gap-2">
            {tab === 'pubchem' && (
              <div>
                <label className="text-[11px] text-slate-500 block mb-1">{language === 'ru' ? 'Тип запроса' : 'Query mode'}</label>
                <select
                  value={apiMode}
                  onChange={(e) => setApiMode(e.target.value as typeof apiMode)}
                  className="px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
                >
                  <option value="name">{t.search.modeName}</option>
                  <option value="smiles">{t.search.modeSmiles}</option>
                  <option value="formula">{t.search.modeFormula}</option>
                  <option value="cid">{t.search.modeCid}</option>
                </select>
              </div>
            )}
            <div className="flex-1 min-w-[220px]">
              <label className="text-[11px] text-slate-500 block mb-1">
                {tab === 'pubchem' ? 'PubChem PUG REST Query' : 'ChEMBL REST Query'}
              </label>
              <input
                value={apiQuery}
                onChange={(e) => setApiQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && runExternalSearch(tab)}
                placeholder={tab === 'pubchem' ? 'aspirin, C9H8O4, 2244...' : 'imatinib, paracetamol...'}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              />
            </div>
            <button
              onClick={() => runExternalSearch(tab)}
              disabled={apiLoading}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50"
            >
              {apiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SearchIcon className="w-3.5 h-3.5" />}
              {t.common.search}
            </button>
          </div>

          {apiError && (
            <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-500">
              {apiError}
            </div>
          )}

          {apiSource && (
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <Database className="w-3.5 h-3.5 text-teal-500" />
              <span>{t.common.source}: {apiSource} · {apiResults.length} {t.common.molecules}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {apiResults.map((m) => {
              const isAdded = addedIds.has(m.id) || isDuplicateMolecule(m);
              return (
                <div key={m.id} className="density-pad rounded-2xl glass-card flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{m.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{m.provenance.externalId} · {m.formula}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-center py-1 bg-slate-50 dark:bg-[#0B101A] rounded">
                    <Molecule2D graph={m.graph} width={180} height={100} dark={dark} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <div>MW: {m.molecularWeight.toFixed(1)}</div>
                    <div>LogP: {m.logP.toFixed(2)}</div>
                    <div>TPSA: {m.tpsa.toFixed(1)}</div>
                  </div>
                  {m.toxicity.isBlocked ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-rose-500 mt-auto">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      {t.common.blocked}
                    </div>
                  ) : (
                    <button
                      onClick={() => handleAddExternal(m)}
                      disabled={isAdded}
                      className={`mt-auto flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                        isAdded
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                          : 'bg-teal-600 hover:bg-teal-500 text-white'
                      }`}
                    >
                      {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      {isAdded ? t.search.added : t.search.addToProject}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* IMPORT */}
      {tab === 'import' && (
        <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
          <p className="text-xs text-slate-600 dark:text-slate-300">{t.search.importLabel}</p>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
              <Upload className="w-3.5 h-3.5" />
              {language === 'ru' ? 'Загрузить .sdf / .mol / .csv / .tsv / .smi' : 'Load .sdf / .mol / .csv / .tsv / .smi'}
              <input type="file" accept=".smi,.txt,.csv,.tsv,.mol,.sdf" onChange={handleFileUpload} className="hidden" />
            </label>
            <span className="text-[11px] text-slate-500">{t.search.safetyNotice}</span>
          </div>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={10}
            placeholder={'name,smiles,tags\nEthanol,CCO,solvent|polar\nAspirin,CC(=O)Oc1ccccc1C(=O)O,cox|reference\nPhenol,c1ccc(O)cc1,aromatic'}
            className="w-full p-3 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-teal-500"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-mono text-teal-600 dark:text-teal-400">{importSummary}</span>
            <button
              onClick={handleImportParse}
              className="px-4 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
            >
              {t.search.importBtn}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
