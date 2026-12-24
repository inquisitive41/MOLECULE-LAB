import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  Eraser,
  LayoutGrid,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import {
  buildMoleculeRecord,
  genId,
  generate2DCoords,
  generate3DCoords,
  getBondOrderSum,
  graphToSmiles,
  inferImplicitHydrogens,
  parseSmiles,
} from '../../shared/chemEngine.ts';
import { EDITOR_ELEMENTS, getElement } from '../../shared/elements.ts';
import type { AtomNode, BondEdge, BondOrder, Language, MolecularGraph, MoleculeRecord } from '../../shared/types.ts';
import { TRANSLATIONS } from '../i18n/translations.ts';

interface StructureDesignerProps {
  activeMolecule: MoleculeRecord | null;
  language: Language;
  dark: boolean;
  onSaveMolecule: (mol: MoleculeRecord) => void;
  onUpdateMolecule?: (mol: MoleculeRecord) => void;
  onOpen3D: (mol: MoleculeRecord) => void;
}

type ToolMode = 'select' | 'atom' | 'bond' | 'delete' | 'charge';

export function StructureDesigner({
  activeMolecule,
  language,
  dark,
  onSaveMolecule,
  onUpdateMolecule,
  onOpen3D,
}: StructureDesignerProps) {
  const t = TRANSLATIONS[language];
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStartGraphRef = useRef<MolecularGraph | null>(null);

  const initialGraph = useMemo<MolecularGraph>(() => {
    if (activeMolecule?.graph?.atoms?.length) {
      return {
        atoms: activeMolecule.graph.atoms.map((a) => ({ ...a })),
        bonds: activeMolecule.graph.bonds.map((b) => ({ ...b })),
      };
    }
    return parseSmiles('c1ccccc1');
  }, [activeMolecule?.id]);

  const [graph, setGraph] = useState<MolecularGraph>(initialGraph);
  const [undoStack, setUndoStack] = useState<MolecularGraph[]>([]);
  const [redoStack, setRedoStack] = useState<MolecularGraph[]>([]);
  const [name, setName] = useState(activeMolecule?.name || 'Custom Structure');
  const [smilesInput, setSmilesInput] = useState(activeMolecule?.smiles || 'c1ccccc1');
  const [smilesError, setSmilesError] = useState('');

  const [tool, setTool] = useState<ToolMode>('atom');
  const [activeElement, setActiveElement] = useState('C');
  const [activeBondOrder, setActiveBondOrder] = useState<BondOrder>(1);
  const [selectedAtomId, setSelectedAtomId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<null | 'copy' | 'update'>(null);

  // Sync canvas, name, SMILES, and undo history when active molecule switches
  useEffect(() => {
    if (activeMolecule?.graph?.atoms?.length) {
      setGraph({
        atoms: activeMolecule.graph.atoms.map((a) => ({ ...a })),
        bonds: activeMolecule.graph.bonds.map((b) => ({ ...b })),
      });
      setName(activeMolecule.name);
      setSmilesInput(activeMolecule.smiles);
    } else {
      setGraph(parseSmiles('c1ccccc1'));
      setName('Custom Structure');
      setSmilesInput('c1ccccc1');
    }
    setUndoStack([]);
    setRedoStack([]);
    setSelectedAtomId(null);
    setSmilesError('');
  }, [activeMolecule?.id]);

  const commitGraph = (next: MolecularGraph) => {
    setUndoStack((prev) => [...prev.slice(-29), graph]);
    setRedoStack([]);
    setGraph(next);
  };

  const previewRecord = useMemo(() => {
    if (graph.atoms.length === 0) return null;
    try {
      return buildMoleculeRecord({
        id: activeMolecule?.id || genId('MOL'),
        name: name.trim() || 'Custom Structure',
        smiles: graphToSmiles(graph),
        graph,
        provenance: {
          source: 'user_editor',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
    } catch {
      return null;
    }
  }, [graph, name, activeMolecule?.id]);

  const invalidAtomIds = useMemo(() => {
    const bad = new Set<string>();
    for (const a of graph.atoms) {
      const orderSum = getBondOrderSum(a.id, graph.bonds);
      const maxVal = Math.max(...getElement(a.element).standardValences) + Math.max(0, a.charge ?? 0);
      if (orderSum > maxVal + 0.5) bad.add(a.id);
    }
    return bad;
  }, [graph]);

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const viewW = 760;
    const viewH = 480;
    const x = ((e.clientX - rect.left) / rect.width) * viewW - viewW / 2;
    const y = ((e.clientY - rect.top) / rect.height) * viewH - viewH / 2;
    return { x, y };
  };

  const handleCanvasClick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.target !== svgRef.current && (e.target as Element).getAttribute('data-bg') !== 'true') return;
    if (tool !== 'atom') {
      setSelectedAtomId(null);
      return;
    }
    const { x, y } = getSvgCoords(e);
    const newAtom: AtomNode = {
      id: genId('a'),
      element: activeElement,
      x,
      y,
      charge: 0,
    };
    const nextBonds = [...graph.bonds];
    if (selectedAtomId && graph.atoms.some((a) => a.id === selectedAtomId)) {
      nextBonds.push({
        id: genId('b'),
        from: selectedAtomId,
        to: newAtom.id,
        order: activeBondOrder,
        aromatic: activeBondOrder === 1.5,
      });
    }
    commitGraph({ atoms: [...graph.atoms, newAtom], bonds: nextBonds });
    setSelectedAtomId(newAtom.id);
  };

  const handleAtomPointerDown = (e: React.PointerEvent, atomId: string) => {
    e.stopPropagation();
    if (tool === 'select') {
      dragStartGraphRef.current = {
        atoms: graph.atoms.map((a) => ({ ...a })),
        bonds: graph.bonds.map((b) => ({ ...b })),
      };
      setDraggingId(atomId);
      setSelectedAtomId(atomId);
      return;
    }
    if (tool === 'delete') {
      commitGraph({
        atoms: graph.atoms.filter((a) => a.id !== atomId),
        bonds: graph.bonds.filter((b) => b.from !== atomId && b.to !== atomId),
      });
      if (selectedAtomId === atomId) setSelectedAtomId(null);
      return;
    }
    if (tool === 'charge') {
      commitGraph({
        ...graph,
        atoms: graph.atoms.map((a) => {
          if (a.id !== atomId) return a;
          const next = (a.charge ?? 0) >= 2 ? -2 : (a.charge ?? 0) + 1;
          return { ...a, charge: next };
        }),
      });
      return;
    }
    if (tool === 'atom') {
      if (selectedAtomId && selectedAtomId !== atomId) {
        const exists = graph.bonds.find(
          (b) => (b.from === selectedAtomId && b.to === atomId) || (b.from === atomId && b.to === selectedAtomId),
        );
        if (!exists) {
          commitGraph({
            ...graph,
            bonds: [
              ...graph.bonds,
              { id: genId('b'), from: selectedAtomId, to: atomId, order: activeBondOrder, aromatic: activeBondOrder === 1.5 },
            ],
          });
        }
        setSelectedAtomId(atomId);
      } else {
        // Change element of clicked atom
        commitGraph({
          ...graph,
          atoms: graph.atoms.map((a) => (a.id === atomId ? { ...a, element: activeElement } : a)),
        });
        setSelectedAtomId(atomId);
      }
      return;
    }
    if (tool === 'bond') {
      if (!selectedAtomId) {
        setSelectedAtomId(atomId);
      } else if (selectedAtomId === atomId) {
        setSelectedAtomId(null);
      } else {
        const exists = graph.bonds.find(
          (b) => (b.from === selectedAtomId && b.to === atomId) || (b.from === atomId && b.to === selectedAtomId),
        );
        if (exists) {
          const nextOrder: BondOrder = exists.order === 1 ? 2 : exists.order === 2 ? 3 : exists.order === 3 ? 1.5 : 1;
          commitGraph({
            ...graph,
            bonds: graph.bonds.map((b) =>
              b.id === exists.id ? { ...b, order: nextOrder, aromatic: nextOrder === 1.5 } : b,
            ),
          });
        } else {
          commitGraph({
            ...graph,
            bonds: [
              ...graph.bonds,
              { id: genId('b'), from: selectedAtomId, to: atomId, order: activeBondOrder, aromatic: activeBondOrder === 1.5 },
            ],
          });
        }
        setSelectedAtomId(null);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingId) return;
    const { x, y } = getSvgCoords(e);
    setGraph((prev) => ({
      ...prev,
      atoms: prev.atoms.map((a) => (a.id === draggingId ? { ...a, x, y } : a)),
    }));
  };

  const handlePointerUp = () => {
    if (draggingId) {
      const start = dragStartGraphRef.current;
      dragStartGraphRef.current = null;
      if (start) {
        const moved = start.atoms.some((a, i) => {
          const cur = graph.atoms[i];
          return !cur || Math.hypot(cur.x - a.x, cur.y - a.y) > 0.5;
        });
        if (moved) {
          setUndoStack((prev) => [...prev.slice(-29), start]);
          setRedoStack([]);
        }
      }
      setDraggingId(null);
    }
  };

  const handleBondClick = (e: React.MouseEvent, bond: BondEdge) => {
    e.stopPropagation();
    if (tool === 'delete') {
      commitGraph({
        ...graph,
        bonds: graph.bonds.filter((b) => b.id !== bond.id),
      });
      return;
    }
    const cycle: BondOrder[] = [1, 2, 3, 1.5];
    const nextOrder = cycle[(cycle.indexOf(bond.order) + 1) % cycle.length];
    commitGraph({
      ...graph,
      bonds: graph.bonds.map((b) =>
        b.id === bond.id ? { ...b, order: nextOrder, aromatic: nextOrder === 1.5 } : b,
      ),
    });
  };

  const addRingTemplate = (size: 5 | 6, aromatic: boolean, heteroN = false) => {
    const r = 46 / (2 * Math.sin(Math.PI / size));
    const offsetX = graph.atoms.length > 0 ? Math.max(...graph.atoms.map((a) => a.x)) + r + 52 : 0;
    const newAtoms: AtomNode[] = [];
    const newBonds: BondEdge[] = [];
    for (let i = 0; i < size; i += 1) {
      const ang = (i * 2 * Math.PI) / size - Math.PI / 2;
      newAtoms.push({
        id: genId('a'),
        element: heteroN && i === 0 ? 'N' : 'C',
        x: offsetX + Math.cos(ang) * r,
        y: Math.sin(ang) * r,
        aromatic,
        charge: 0,
      });
    }
    for (let i = 0; i < size; i += 1) {
      newBonds.push({
        id: genId('b'),
        from: newAtoms[i].id,
        to: newAtoms[(i + 1) % size].id,
        order: aromatic ? 1.5 : 1,
        aromatic,
      });
    }
    commitGraph({
      atoms: [...graph.atoms, ...newAtoms],
      bonds: [...graph.bonds, ...newBonds],
    });
  };

  const addSmilesTemplate = (templateSmiles: string) => {
    const parsed = parseSmiles(templateSmiles);
    const offsetX = graph.atoms.length > 0 ? Math.max(...graph.atoms.map((a) => a.x)) + 110 : 0;
    const idMap = new Map<string, string>();
    const newAtoms: AtomNode[] = parsed.atoms.map((a) => {
      const nid = genId('a');
      idMap.set(a.id, nid);
      return { ...a, id: nid, x: a.x + offsetX, y: a.y };
    });
    const newBonds: BondEdge[] = parsed.bonds.map((b) => ({
      ...b,
      id: genId('b'),
      from: idMap.get(b.from) ?? b.from,
      to: idMap.get(b.to) ?? b.to,
    }));
    commitGraph({ atoms: [...graph.atoms, ...newAtoms], bonds: [...graph.bonds, ...newBonds] });
  };

  const addFunctionalGroup = (
    groupAtoms: Array<{ element: string; bondOrder: BondOrder; attachTo?: number; dx: number; dy: number }>,
  ) => {
    const anchor = selectedAtomId ? graph.atoms.find((a) => a.id === selectedAtomId) : null;
    const baseX = anchor ? anchor.x : graph.atoms.length > 0 ? Math.max(...graph.atoms.map((a) => a.x)) + 64 : 0;
    const baseY = anchor ? anchor.y : 0;

    // Pick outward angle away from anchor's existing neighbors if attached
    let dirX = 1;
    let dirY = 0;
    if (anchor) {
      const nbrs = graph.bonds
        .filter((b) => b.from === anchor.id || b.to === anchor.id)
        .map((b) => graph.atoms.find((a) => a.id === (b.from === anchor.id ? b.to : b.from)))
        .filter((a): a is AtomNode => Boolean(a));
      if (nbrs.length > 0) {
        const vx = nbrs.reduce((s, n) => s + (anchor.x - n.x), 0);
        const vy = nbrs.reduce((s, n) => s + (anchor.y - n.y), 0);
        const len = Math.hypot(vx, vy);
        if (len > 1) {
          dirX = vx / len;
          dirY = vy / len;
        }
      }
    }
    const perpX = -dirY;
    const perpY = dirX;

    const added: AtomNode[] = [];
    const addedBonds: BondEdge[] = [];
    groupAtoms.forEach((spec, idx) => {
      const na: AtomNode = {
        id: genId('a'),
        element: spec.element,
        x: baseX + dirX * spec.dx + perpX * spec.dy,
        y: baseY + dirY * spec.dx + perpY * spec.dy,
        charge: 0,
      };
      added.push(na);
      if (idx === 0) {
        if (anchor) {
          addedBonds.push({
            id: genId('b'),
            from: anchor.id,
            to: na.id,
            order: spec.bondOrder,
            aromatic: false,
          });
        }
      } else {
        const parentIdx = spec.attachTo ?? 0;
        const parentAtom = added[parentIdx];
        if (parentAtom) {
          addedBonds.push({
            id: genId('b'),
            from: parentAtom.id,
            to: na.id,
            order: spec.bondOrder,
            aromatic: false,
          });
        }
      }
    });

    commitGraph({
      atoms: [...graph.atoms, ...added],
      bonds: [...graph.bonds, ...addedBonds],
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, graph]);
    setUndoStack((u) => u.slice(0, -1));
    setGraph(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, graph]);
    setRedoStack((r) => r.slice(0, -1));
    setGraph(next);
  };

  const handleAutoLayout = () => {
    const laid = generate2DCoords({
      atoms: graph.atoms.map((a) => ({ ...a, x3d: undefined, y3d: undefined, z3d: undefined })),
      bonds: graph.bonds,
    });
    commitGraph(laid);
  };

  const handleLoadSmiles = () => {
    setSmilesError('');
    try {
      const parsed = parseSmiles(smilesInput);
      commitGraph(parsed);
    } catch (err) {
      setSmilesError(err instanceof Error ? err.message : 'Invalid SMILES');
    }
  };

  const buildCurrentRecord = (keepExistingId = false): MoleculeRecord | null => {
    if (graph.atoms.length === 0) return null;
    const with3D = generate3DCoords({
      atoms: graph.atoms.map((a) => ({ ...a, x3d: undefined, y3d: undefined, z3d: undefined })),
      bonds: graph.bonds,
    });
    const now = new Date().toISOString();
    const isUpdate = keepExistingId && Boolean(activeMolecule);
    const nextSmiles = graphToSmiles(with3D);
    const structureUnchanged = isUpdate && activeMolecule!.smiles === nextSmiles;
    return buildMoleculeRecord({
      id: isUpdate ? activeMolecule!.id : genId('EDT'),
      name: name.trim() || 'Custom Structure',
      smiles: nextSmiles,
      graph: with3D,
      provenance: {
        source: 'user_editor',
        externalId: structureUnchanged ? activeMolecule!.provenance.externalId : undefined,
        parentId: !isUpdate && activeMolecule ? activeMolecule.id : activeMolecule?.provenance.parentId,
        operation: isUpdate ? 'edited_in_2d' : activeMolecule ? 'saved_copy' : 'drawn_in_2d',
        createdAt: isUpdate ? activeMolecule!.provenance.createdAt : now,
        updatedAt: now,
      },
      externalProps: structureUnchanged ? activeMolecule!.externalProps : undefined,
      qmResults: structureUnchanged ? activeMolecule!.qmResults : undefined,
      reviewStatus: isUpdate ? activeMolecule!.reviewStatus : undefined,
      tags: isUpdate ? activeMolecule!.tags : undefined,
      notes: isUpdate ? activeMolecule!.notes : undefined,
    });
  };

  const handleSaveCopy = () => {
    const rec = buildCurrentRecord(false);
    if (!rec) return;
    onSaveMolecule(rec);
    setSavedNotice('copy');
    setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleUpdateCurrent = () => {
    const rec = buildCurrentRecord(true);
    if (!rec) return;
    if (onUpdateMolecule && activeMolecule) {
      onUpdateMolecule(rec);
      setSavedNotice('update');
    } else {
      onSaveMolecule(rec);
      setSavedNotice('copy');
    }
    setTimeout(() => setSavedNotice(null), 2000);
  };

  const handleSend3D = () => {
    const rec = buildCurrentRecord(false);
    if (!rec) return;
    onOpen3D(rec);
  };

  const atomMap = useMemo(() => new Map(graph.atoms.map((a) => [a.id, a])), [graph.atoms]);
  const bondStroke = dark ? '#94A3B8' : '#334155';
  const bgHalo = dark ? '#0C121D' : '#FFFFFF';

  return (
    <div className="flex flex-col gap-4 h-full">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.designer.title}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.designer.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSend3D}
            disabled={graph.atoms.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Box className="w-3.5 h-3.5" />
            {t.designer.sendTo3D}
          </button>
          {activeMolecule && onUpdateMolecule && (
            <button
              onClick={handleUpdateCurrent}
              disabled={graph.atoms.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-teal-500/60 bg-teal-600/15 text-teal-700 dark:text-teal-300 hover:bg-teal-600/25 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              {savedNotice === 'update'
                ? language === 'ru' ? 'Обновлено' : 'Updated'
                : language === 'ru' ? 'Обновить текущую' : 'Update Current'}
            </button>
          )}
          <button
            onClick={handleSaveCopy}
            disabled={graph.atoms.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savedNotice === 'copy'
              ? language === 'ru' ? 'Копия сохранена' : 'Copy Saved'
              : activeMolecule
                ? language === 'ru' ? 'Сохранить копию' : 'Save as Copy'
                : t.designer.saveToProject}
          </button>
        </div>
      </div>

      {/* SMILES Loader & Name Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 p-3.5 rounded-xl glass-panel">
        <div className="lg:col-span-4 flex flex-col gap-1">
          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{t.designer.moleculeName}</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="glass-input px-3 py-1.5 text-xs rounded-lg text-slate-900 dark:text-slate-100"
          />
        </div>
        <div className="lg:col-span-8 flex flex-col gap-1">
          <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{t.designer.smilesInput}</label>
          <div className="flex gap-2">
            <input
              value={smilesInput}
              onChange={(e) => setSmilesInput(e.target.value)}
              placeholder="CC(=O)Oc1ccccc1C(=O)O"
              className="glass-input flex-1 px-3 py-1.5 text-xs font-mono rounded-lg text-slate-900 dark:text-slate-100"
            />
            <button
              onClick={handleLoadSmiles}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-slate-800/90 dark:bg-slate-700/80 text-white hover:bg-slate-700 dark:hover:bg-slate-600 border border-white/10 transition whitespace-nowrap shrink-0"
            >
              {t.designer.loadSmiles}
            </button>
          </div>
          {smilesError && <p className="text-[11px] text-rose-500">{smilesError}</p>}
        </div>
      </div>

      {/* Main Editor Stage */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 flex-1 min-h-[460px]">
        {/* Left Tool Palette */}
        <div className="xl:col-span-3 flex flex-col gap-3 p-3.5 rounded-xl glass-panel">
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
              {language === 'ru' ? 'Инструменты' : 'Tools'}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'select', icon: MousePointer2, label: t.designer.toolSelect },
                  { id: 'atom', icon: Plus, label: t.designer.toolAtom },
                  { id: 'bond', icon: Minus, label: t.designer.toolBond },
                  { id: 'delete', icon: Eraser, label: t.designer.toolDelete },
                  { id: 'charge', icon: Plus, label: t.designer.toolCharge },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setTool(item.id);
                      if (item.id !== 'bond') setSelectedAtomId(null);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors ${
                      active
                        ? 'bg-teal-600/15 border-teal-500 text-teal-600 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
              {language === 'ru' ? 'Атомы' : 'Elements'}
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {EDITOR_ELEMENTS.map((sym) => {
                const el = getElement(sym);
                const active = activeElement === sym;
                return (
                  <button
                    key={sym}
                    onClick={() => {
                      setActiveElement(sym);
                      setTool('atom');
                    }}
                    className={`px-2 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors ${
                      active
                        ? 'border-teal-500 bg-teal-600/20 text-teal-700 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={`${el.nameEn} (${el.atomicWeight})`}
                  >
                    <span style={{ color: sym === 'C' ? undefined : el.cpkHex }}>{sym}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">
              {language === 'ru' ? 'Тип связи' : 'Bond Order'}
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {([
                { order: 1, label: '—' },
                { order: 2, label: '=' },
                { order: 3, label: '≡' },
                { order: 1.5, label: '≈' },
              ] as const).map((b) => (
                <button
                  key={b.order}
                  onClick={() => setActiveBondOrder(b.order)}
                  className={`py-1.5 text-sm font-mono font-semibold rounded-md border ${
                    activeBondOrder === b.order
                      ? 'border-teal-500 bg-teal-600/20 text-teal-700 dark:text-teal-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-2">{t.designer.rings}</p>
            <div className="grid grid-cols-2 gap-1.5">
              <button onClick={() => addRingTemplate(6, true)} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Бензол (6)' : 'Benzene (6)'}
              </button>
              <button onClick={() => addRingTemplate(6, false)} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Циклогексан' : 'Cyclohexane'}
              </button>
              <button onClick={() => addRingTemplate(5, false)} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Циклопентан' : 'Cyclopentane'}
              </button>
              <button onClick={() => addRingTemplate(6, true, true)} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Пиридин' : 'Pyridine'}
              </button>
              <button onClick={() => addSmilesTemplate('c1ccc2[nH]ccc2c1')} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Индол' : 'Indole'}
              </button>
              <button onClick={() => addSmilesTemplate('c1cncnc1')} className="px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800">
                {language === 'ru' ? 'Пиримидин' : 'Pyrimidine'}
              </button>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              {language === 'ru' ? 'Функциональные группы' : 'Functional Groups'}
              {selectedAtomId ? (
                <span className="ml-1 text-teal-500 font-mono">→ {selectedAtomId}</span>
              ) : null}
            </p>
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: '-OH', run: () => addFunctionalGroup([{ element: 'O', bondOrder: 1, dx: 44, dy: 0 }]) },
                { label: '-NH₂', run: () => addFunctionalGroup([{ element: 'N', bondOrder: 1, dx: 44, dy: 0 }]) },
                { label: '-OCH₃', run: () => addFunctionalGroup([{ element: 'O', bondOrder: 1, dx: 42, dy: 0 }, { element: 'C', bondOrder: 1, attachTo: 0, dx: 76, dy: 24 }]) },
                { label: '-CN', run: () => addFunctionalGroup([{ element: 'C', bondOrder: 1, dx: 42, dy: 0 }, { element: 'N', bondOrder: 3, attachTo: 0, dx: 82, dy: 0 }]) },
                { label: '-COOH', run: () => addFunctionalGroup([{ element: 'C', bondOrder: 1, dx: 44, dy: 0 }, { element: 'O', bondOrder: 2, attachTo: 0, dx: 70, dy: -32 }, { element: 'O', bondOrder: 1, attachTo: 0, dx: 70, dy: 32 }]) },
                { label: '-CF₃', run: () => addFunctionalGroup([{ element: 'C', bondOrder: 1, dx: 44, dy: 0 }, { element: 'F', bondOrder: 1, attachTo: 0, dx: 72, dy: -30 }, { element: 'F', bondOrder: 1, attachTo: 0, dx: 82, dy: 0 }, { element: 'F', bondOrder: 1, attachTo: 0, dx: 72, dy: 30 }]) },
                { label: '-SO₂NH₂', run: () => addFunctionalGroup([{ element: 'S', bondOrder: 1, dx: 44, dy: 0 }, { element: 'O', bondOrder: 2, attachTo: 0, dx: 44, dy: -36 }, { element: 'O', bondOrder: 2, attachTo: 0, dx: 44, dy: 36 }, { element: 'N', bondOrder: 1, attachTo: 0, dx: 84, dy: 0 }]) },
              ].map((fg) => (
                <button
                  key={fg.label}
                  onClick={fg.run}
                  title={language === 'ru' ? 'Присоединить к выбранному атому или добавить на холст' : 'Attach to selected atom or place on canvas'}
                  className="px-1.5 py-1 text-[11px] font-mono rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-teal-500/60 hover:bg-teal-600/10"
                >
                  {fg.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-auto flex flex-wrap gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button onClick={handleUndo} disabled={undoStack.length === 0} className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200">
              <Undo2 className="w-3.5 h-3.5" /> {t.designer.undo}
            </button>
            <button onClick={handleRedo} disabled={redoStack.length === 0} className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200">
              <Redo2 className="w-3.5 h-3.5" /> {t.designer.redo}
            </button>
            <button onClick={handleAutoLayout} className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
              <LayoutGrid className="w-3.5 h-3.5" /> {t.designer.autoLayout}
            </button>
            <button onClick={() => commitGraph({ atoms: [], bonds: [] })} className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-rose-500/40 text-rose-600 dark:text-rose-400">
              <Trash2 className="w-3.5 h-3.5" /> {t.designer.clear}
            </button>
          </div>
        </div>

        {/* Interactive SVG Canvas */}
        <div className="xl:col-span-9 flex flex-col rounded-xl overflow-hidden glass-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200/60 dark:border-white/10 text-xs">
            <div className="flex items-center gap-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <span>{previewRecord?.formula || '—'}</span>
              <span aria-hidden="true">·</span>
              <span>{previewRecord ? `${previewRecord.molecularWeight.toFixed(2)} g/mol` : '0.00 g/mol'}</span>
              <span aria-hidden="true">·</span>
              <span>{graph.atoms.length} {language === 'ru' ? 'атом.' : 'atoms'} / {graph.bonds.length} {language === 'ru' ? 'св.' : 'bonds'}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {invalidAtomIds.size > 0 ? (
                <span className="flex items-center gap-1 text-rose-500 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {t.designer.valenceError} ({invalidAtomIds.size})
                </span>
              ) : (
                <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t.designer.valenceValid}
                </span>
              )}
            </div>
          </div>

          <svg
            ref={svgRef}
            viewBox="-380 -240 760 480"
            className="w-full flex-1 min-h-[400px] select-none cursor-crosshair touch-none"
            onPointerDown={handleCanvasClick}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            {/* Subtle scientific coordinate grid */}
            <defs>
              <pattern id="chemGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                <path
                  d="M 32 0 L 0 0 0 32"
                  fill="none"
                  stroke={dark ? 'rgba(148,163,184,0.06)' : 'rgba(15,23,42,0.05)'}
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect x="-380" y="-240" width="760" height="480" fill="url(#chemGrid)" data-bg="true" />

            {/* Bonds */}
            {graph.bonds.map((b) => {
              const a1 = atomMap.get(b.from);
              const a2 = atomMap.get(b.to);
              if (!a1 || !a2) return null;
              const dx = a2.x - a1.x;
              const dy = a2.y - a1.y;
              const len = Math.hypot(dx, dy) || 1;
              const nx = (-dy / len) * 3.5;
              const ny = (dx / len) * 3.5;

              return (
                <g key={b.id} onClick={(e) => handleBondClick(e, b)} className="cursor-pointer">
                  <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke="transparent" strokeWidth={12} />
                  {b.order === 2 ? (
                    <>
                      <line x1={a1.x + nx} y1={a1.y + ny} x2={a2.x + nx} y2={a2.y + ny} stroke={bondStroke} strokeWidth={2.2} strokeLinecap="round" />
                      <line x1={a1.x - nx} y1={a1.y - ny} x2={a2.x - nx} y2={a2.y - ny} stroke={bondStroke} strokeWidth={2.2} strokeLinecap="round" />
                    </>
                  ) : b.order === 3 ? (
                    <>
                      <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke={bondStroke} strokeWidth={2} strokeLinecap="round" />
                      <line x1={a1.x + nx * 1.6} y1={a1.y + ny * 1.6} x2={a2.x + nx * 1.6} y2={a2.y + ny * 1.6} stroke={bondStroke} strokeWidth={2} strokeLinecap="round" />
                      <line x1={a1.x - nx * 1.6} y1={a1.y - ny * 1.6} x2={a2.x - nx * 1.6} y2={a2.y - ny * 1.6} stroke={bondStroke} strokeWidth={2} strokeLinecap="round" />
                    </>
                  ) : b.order === 1.5 || b.aromatic ? (
                    <>
                      <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke={bondStroke} strokeWidth={2.2} strokeLinecap="round" />
                      <line x1={a1.x + nx * 1.3} y1={a1.y + ny * 1.3} x2={a2.x + nx * 1.3} y2={a2.y + ny * 1.3} stroke={bondStroke} strokeWidth={1.6} strokeDasharray="4 3" />
                    </>
                  ) : (
                    <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke={bondStroke} strokeWidth={2.2} strokeLinecap="round" />
                  )}
                </g>
              );
            })}

            {/* Atoms */}
            {graph.atoms.map((a) => {
              const el = getElement(a.element);
              const isSelected = selectedAtomId === a.id;
              const isBad = invalidAtomIds.has(a.id);
              const hCount = inferImplicitHydrogens(a, getBondOrderSum(a.id, graph.bonds));
              const showText = a.element !== 'C' || (a.charge && a.charge !== 0) || isSelected || isBad;
              const chg = a.charge && a.charge !== 0 ? (a.charge > 0 ? `+${a.charge > 1 ? a.charge : ''}` : `${a.charge < -1 ? a.charge : '-'}`) : '';
              return (
                <g
                  key={a.id}
                  onPointerDown={(e) => handleAtomPointerDown(e, a.id)}
                  className="cursor-pointer"
                >
                  {(isSelected || isBad) && (
                    <circle
                      cx={a.x}
                      cy={a.y}
                      r={18}
                      fill={isBad ? 'rgba(239,68,68,0.18)' : 'rgba(20,184,166,0.22)'}
                      stroke={isBad ? '#EF4444' : '#14B8A6'}
                      strokeWidth={1.5}
                    />
                  )}
                  <circle cx={a.x} cy={a.y} r={12} fill={showText ? bgHalo : 'transparent'} />
                  {showText ? (
                    <text
                      x={a.x}
                      y={a.y + 5}
                      textAnchor="middle"
                      fill={a.element === 'C' ? (dark ? '#E2E8F0' : '#0F172A') : el.cpkHex}
                      fontSize={13}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                    >
                      {a.element}
                      {hCount > 0 && a.element !== 'C' ? (hCount > 1 ? `H${hCount}` : 'H') : ''}
                      {chg}
                    </text>
                  ) : (
                    <circle cx={a.x} cy={a.y} r={4} fill={dark ? 'rgba(148,163,184,0.35)' : 'rgba(51,65,85,0.25)'} />
                  )}
                </g>
              );
            })}
          </svg>

          {/* Bottom live provenance & toxicity strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span className="truncate max-w-xl">
              SMILES: {previewRecord?.smiles || '—'}
            </span>
            <span>
              {previewRecord?.toxicity.isBlocked
                ? `BLOCKED: ${previewRecord.toxicity.blockReason}`
                : previewRecord
                  ? `LogP~${previewRecord.logP.toFixed(2)} · TPSA ${previewRecord.tpsa.toFixed(1)} Å² · HBD ${previewRecord.hbd} · HBA ${previewRecord.hba}`
                  : ''}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
