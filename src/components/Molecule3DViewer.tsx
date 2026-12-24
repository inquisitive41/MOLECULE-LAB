import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Camera, ChevronDown, ChevronUp, Download, Layers, RotateCcw, RefreshCw, X } from 'lucide-react';
import { exportPdb, exportXyzFromGraph, generateConformers } from '../../shared/chemEngine.ts';
import { getElement } from '../../shared/elements.ts';
import type { ConformerEntry, Language, MoleculeRecord } from '../../shared/types.ts';
import { TRANSLATIONS } from '../i18n/translations.ts';

type RepMode = 'ball_stick' | 'space_fill' | 'stick' | 'wireframe' | 'surface';

interface Molecule3DViewerProps {
  molecule: MoleculeRecord | null;
  language: Language;
  dark: boolean;
  onRunFFOpt?: () => void;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _mid = new THREE.Vector3();

function computeAngleDeg(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): number {
  const u = a.clone().sub(b).normalize();
  const v = c.clone().sub(b).normalize();
  const dot = Math.max(-1, Math.min(1, u.dot(v)));
  return (Math.acos(dot) * 180) / Math.PI;
}

function computeDihedralDeg(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3): number {
  const b0 = p0.clone().sub(p1);
  const b1 = p2.clone().sub(p1).normalize();
  const b2 = p3.clone().sub(p2);
  const v = b0.clone().sub(b1.clone().multiplyScalar(b0.dot(b1)));
  const w = b2.clone().sub(b1.clone().multiplyScalar(b2.dot(b1)));
  const x = v.dot(w);
  const y = b1.clone().cross(v).dot(w);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

export function Molecule3DViewer({ molecule, language, dark, onRunFFOpt }: Molecule3DViewerProps) {
  const t = TRANSLATIONS[language];
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [mode, setMode] = useState<RepMode>('ball_stick');
  const [selectedAtomIds, setSelectedAtomIds] = useState<string[]>([]);
  const [autoSpin, setAutoSpin] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [conformers, setConformers] = useState<ConformerEntry[]>([]);
  const [activeConformerIdx, setActiveConformerIdx] = useState(0);

  // Reset conformer list whenever the molecule changes
  useEffect(() => {
    setConformers([]);
    setActiveConformerIdx(0);
    setSelectedAtomIds([]);
  }, [molecule?.id]);

  const activeGraph =
    conformers.length > 0 && conformers[activeConformerIdx]
      ? conformers[activeConformerIdx].graph
      : molecule?.graph ?? null;

  // Refs holding persistent Three.js objects so React updates never tear down WebGL
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const molGroupRef = useRef<THREE.Group | null>(null);
  const atomMeshesRef = useRef<THREE.Mesh[]>([]);
  const requestRenderRef = useRef<() => void>(() => {});
  const autoSpinRef = useRef(autoSpin);
  const selectedIdsRef = useRef(selectedAtomIds);
  const moleculeRef = useRef(molecule);
  const modeRef = useRef(mode);
  const darkRef = useRef(dark);

  autoSpinRef.current = autoSpin;
  selectedIdsRef.current = selectedAtomIds;
  moleculeRef.current = molecule;
  modeRef.current = mode;
  darkRef.current = dark;

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let isSoftwareGl = true;
    try {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) {
        setWebglError('WebGL2 is not available on this device.');
        return;
      }
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(probe.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      setWebglError('WebGL initialization failed.');
      return;
    }

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 480);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(darkRef.current ? 0x0b101a : 0xf1f5f9);
    scene.fog = new THREE.Fog(darkRef.current ? 0x0b101a : 0xf1f5f9, 18, 42);

    // Mandatory procedural RoomEnvironment reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, (container.clientWidth || 640) / (container.clientHeight || 480), 0.1, 100);
    camera.position.set(0, 3.5, 11.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.5;
    controls.maxDistance = 32;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.6;

    // Warm/cool 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.1);
    keyLight.position.set(7, 10, 8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 0.95);
    rimLight.position.set(-8, 4, -7);
    scene.add(rimLight);

    // Ground contact shadow plane
    const grid = new THREE.GridHelper(18, 18, 0x334155, 0x1e293b);
    grid.position.y = -4.2;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.35;
    scene.add(grid);

    const molGroup = new THREE.Group();
    scene.add(molGroup);

    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    controlsRef.current = controls;
    molGroupRef.current = molGroup;

    // On-demand render scheduler with software WebGL pacing
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.autoRotate = !isSoftwareGl && autoSpinRef.current;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty || (!isSoftwareGl && autoSpinRef.current)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    // Raycast click to pick atoms for bond/angle/dihedral measurements
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(atomMeshesRef.current, false);
      if (hits.length > 0) {
        const atomId = hits[0].object.userData.atomId as string;
        if (atomId) {
          setSelectedAtomIds((prev) => {
            if (prev.includes(atomId)) return prev.filter((id) => id !== atomId);
            return [...prev.slice(-3), atomId];
          });
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = container.clientWidth || 640;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObs.observe(container);

    requestRender();

    return () => {
      disposed = true;
      resizeObs.disconnect();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Update background when theme changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const hex = dark ? 0x0b101a : 0xf1f5f9;
    scene.background = new THREE.Color(hex);
    scene.fog = new THREE.Fog(hex, 18, 42);
    requestRenderRef.current();
  }, [dark]);

  // Rebuild molecular geometry when molecule, mode, or selection changes
  useEffect(() => {
    const group = molGroupRef.current;
    if (!group) return;

    // Dispose old meshes cleanly
    while (group.children.length > 0) {
      const child = group.children[0] as THREE.Mesh;
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else if (child.material) child.material.dispose();
    }
    atomMeshesRef.current = [];

    if (!activeGraph || activeGraph.atoms.length === 0) {
      requestRenderRef.current();
      return;
    }

    const atomMap = new Map(activeGraph.atoms.map((a) => [a.id, a]));
    const selectedSet = new Set(selectedAtomIds);

    const sphereGeoLow = new THREE.SphereGeometry(1, 20, 14);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 12);

    const getPos = (id: string, out: THREE.Vector3) => {
      const a = atomMap.get(id)!;
      out.set(a.x3d ?? a.x / 30, a.y3d ?? -a.y / 30, a.z3d ?? 0);
      return out;
    };

    // Atoms
    for (const a of activeGraph.atoms) {
      const el = getElement(a.element);
      const isSelected = selectedSet.has(a.id);
      const radius =
        mode === 'space_fill'
          ? el.vdwRadius * 0.85
          : mode === 'stick'
            ? 0.16
            : mode === 'wireframe'
              ? 0.12
              : el.covalentRadius * 0.54 + 0.14;

      const mat = new THREE.MeshStandardMaterial({
        color: isSelected ? 0x14b8a6 : new THREE.Color(el.cpkHex),
        roughness: mode === 'space_fill' ? 0.35 : 0.28,
        metalness: a.element === 'C' ? 0.22 : 0.12,
        emissive: isSelected ? new THREE.Color(0x0f766e) : new THREE.Color(0x000000),
        emissiveIntensity: isSelected ? 0.7 : 0,
        wireframe: mode === 'wireframe',
      });

      const mesh = new THREE.Mesh(sphereGeoLow, mat);
      mesh.position.set(a.x3d ?? a.x / 30, a.y3d ?? -a.y / 30, a.z3d ?? 0);
      mesh.scale.setScalar(radius);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { atomId: a.id, element: a.element };
      group.add(mesh);
      atomMeshesRef.current.push(mesh);

      // Optional translucent Van der Waals surface envelope
      if (mode === 'surface') {
        const surfMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(el.cpkHex),
          transparent: true,
          opacity: 0.24,
          roughness: 0.2,
          metalness: 0.05,
          depthWrite: false,
        });
        const surfMesh = new THREE.Mesh(sphereGeoLow, surfMat);
        surfMesh.position.copy(mesh.position);
        surfMesh.scale.setScalar(el.vdwRadius * 0.92);
        surfMesh.renderOrder = 2;
        group.add(surfMesh);
      }
    }

    // Bonds
    if (mode !== 'space_fill') {
      const bondColor = dark ? 0x94a3b8 : 0x475569;
      for (const b of activeGraph.bonds) {
        if (!atomMap.has(b.from) || !atomMap.has(b.to)) continue;
        getPos(b.from, _v1);
        getPos(b.to, _v2);
        _dir.copy(_v2).sub(_v1);
        const len = _dir.length();
        if (len < 0.01) continue;
        _mid.copy(_v1).add(_v2).multiplyScalar(0.5);
        _quat.setFromUnitVectors(_up, _dir.clone().normalize());

        if (mode === 'wireframe') {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([_v1.clone(), _v2.clone()]);
          const lineMat = new THREE.LineBasicMaterial({ color: bondColor });
          group.add(new THREE.Line(lineGeo, lineMat));
          continue;
        }

        const rBond = mode === 'stick' ? 0.14 : 0.085;
        const offsets = b.order === 2 ? [-0.11, 0.11] : b.order === 3 ? [-0.16, 0, 0.16] : [0];
        const perp = new THREE.Vector3(1, 0, 0);
        if (Math.abs(_dir.clone().normalize().dot(perp)) > 0.9) perp.set(0, 0, 1);
        perp.cross(_dir).normalize();

        for (const off of offsets) {
          const cylMat = new THREE.MeshStandardMaterial({
            color: bondColor,
            roughness: 0.42,
            metalness: 0.35,
          });
          const cyl = new THREE.Mesh(cylGeo, cylMat);
          cyl.position.copy(_mid).addScaledVector(perp, off);
          cyl.quaternion.copy(_quat);
          cyl.scale.set(rBond, len, rBond);
          group.add(cyl);
        }
      }
    }

    // Center camera distance dynamically to molecule bounding radius
    const box = new THREE.Box3().setFromObject(group);
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    if (cameraRef.current && controlsRef.current) {
      const dist = Math.max(5.5, sphere.radius * 3.1);
      controlsRef.current.target.copy(sphere.center);
      const currDir = cameraRef.current.position.clone().sub(controlsRef.current.target).normalize();
      if (currDir.lengthSq() < 0.01) currDir.set(0, 0.3, 1).normalize();
      cameraRef.current.position.copy(sphere.center).addScaledVector(currDir, dist);
    }

    requestRenderRef.current();
  }, [activeGraph, mode, selectedAtomIds, dark]);

  useEffect(() => {
    requestRenderRef.current();
  }, [autoSpin]);

  // Live geometric measurement computation
  const measurement = (() => {
    if (!activeGraph || selectedAtomIds.length < 2) return null;
    const atomMap = new Map(activeGraph.atoms.map((a) => [a.id, a]));
    const pts = selectedAtomIds
      .map((id) => atomMap.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));
    if (pts.length < 2) return null;

    const toVec = (a: (typeof pts)[0], out: THREE.Vector3) =>
      out.set(a.x3d ?? a.x / 30, a.y3d ?? -a.y / 30, a.z3d ?? 0);

    if (pts.length === 2) {
      const d = toVec(pts[0], _v1).distanceTo(toVec(pts[1], _v2));
      return {
        label: t.viewer3d.bondLength,
        atoms: `${pts[0].element}(${pts[0].id}) — ${pts[1].element}(${pts[1].id})`,
        value: `${d.toFixed(3)} Å`,
      };
    }
    if (pts.length === 3) {
      const ang = computeAngleDeg(toVec(pts[0], _v1), toVec(pts[1], _v2), toVec(pts[2], _v3));
      return {
        label: t.viewer3d.bondAngle,
        atoms: `${pts[0].element}—${pts[1].element}—${pts[2].element}`,
        value: `${ang.toFixed(2)}°`,
      };
    }
    const dih = computeDihedralDeg(
      toVec(pts[0], _v1),
      toVec(pts[1], _v2),
      toVec(pts[2], _v3),
      toVec(pts[3], _v4),
    );
    return {
      label: t.viewer3d.dihedral,
      atoms: `${pts[0].element}—${pts[1].element}—${pts[2].element}—${pts[3].element}`,
      value: `${dih.toFixed(2)}°`,
    };
  })();

  const handleResetCamera = () => {
    if (!cameraRef.current || !controlsRef.current || !molGroupRef.current) return;
    const box = new THREE.Box3().setFromObject(molGroupRef.current);
    const sphere = new THREE.Sphere();
    box.getBoundingSphere(sphere);
    const dist = Math.max(5.5, sphere.radius * 3.1);
    controlsRef.current.target.copy(sphere.center);
    cameraRef.current.position.set(sphere.center.x, sphere.center.y + dist * 0.35, sphere.center.z + dist * 0.94);
    requestRenderRef.current();
  };

  const handleExportPng = () => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    if (!renderer || !scene || !camera) return;
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${molecule?.name?.replace(/\s+/g, '_') || 'molecule'}_3d.png`;
    a.click();
  };

  const downloadText = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportXyz = () => {
    if (!molecule || !activeGraph) return;
    const cf = conformers[activeConformerIdx];
    const suffix = cf ? `_conf${activeConformerIdx + 1}` : '';
    const title = `${molecule.name}${cf ? ` (${cf.label}, dE=${cf.deltaEnergyKcal} kcal/mol)` : ''} | ${molecule.formula}`;
    downloadText(`${molecule.name.replace(/\s+/g, '_')}${suffix}.xyz`, exportXyzFromGraph(activeGraph, title));
  };

  const handleExportPdb = () => {
    if (!molecule || !activeGraph) return;
    const cf = conformers[activeConformerIdx];
    const suffix = cf ? `_conf${activeConformerIdx + 1}` : '';
    downloadText(`${molecule.name.replace(/\s+/g, '_')}${suffix}.pdb`, exportPdb(activeGraph, `${molecule.name}${suffix}`));
  };

  // Unique elements present in molecule for legend
  const elementsPresent = molecule
    ? [...new Set(molecule.graph.atoms.map((a) => a.element))]
    : [];

  return (
    <div className="relative w-full h-full min-h-[540px] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B101A]">
      {/* Dedicated isolated WebGL canvas container (no React siblings inside) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center bg-slate-900/90 text-slate-200 text-sm">
          {webglError}
        </div>
      )}

      {/* Minimal Top-Left Readout (solid rgba, no backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 px-3 py-2 rounded-md border border-slate-300/60 dark:border-slate-700/80 bg-white/92 dark:bg-[#0F1623]/92 pointer-events-none">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {molecule ? molecule.name : t.common.selectMolecule}
        </div>
        {molecule && (
          <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-0.5">
            {molecule.formula} · {molecule.molecularWeight.toFixed(2)} g/mol · {molecule.graph.atoms.length} {language === 'ru' ? 'атом.' : 'atoms'}
          </div>
        )}
      </div>

      {/* Live Measurement HUD (only shown when atoms selected) */}
      {measurement && (
        <div className="absolute top-3 right-3 px-3 py-2 rounded-md border border-teal-500/60 bg-white/95 dark:bg-[#0F1623]/95 text-xs min-w-[160px]">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[11px] text-teal-600 dark:text-teal-400 font-medium">{measurement.label}</div>
            <button
              onClick={() => setSelectedAtomIds([])}
              className="text-slate-400 hover:text-rose-500"
              title={t.viewer3d.clearSelection}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white">{measurement.value}</div>
          <div className="text-[11px] font-mono text-slate-500">{measurement.atoms}</div>
        </div>
      )}

      {/* Conformer Explorer Selector (solid rgba, zero backdrop-filter over WebGL) */}
      {conformers.length > 0 && (
        <div
          className={`absolute ${measurement ? 'top-24' : 'top-3'} right-3 p-2.5 rounded-md border border-slate-300/70 dark:border-slate-700 bg-white/95 dark:bg-[#0F1623]/95 text-xs min-w-[180px]`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ru' ? 'Конформеры (FF)' : 'Conformers (FF)'}
            </span>
            <button
              onClick={() => {
                setConformers([]);
                setActiveConformerIdx(0);
              }}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              title="Close conformers"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-1">
            {conformers.map((cf, idx) => (
              <button
                key={cf.id}
                onClick={() => setActiveConformerIdx(idx)}
                className={`flex items-center justify-between gap-3 px-2 py-1 rounded text-[11px] font-mono transition-colors ${
                  activeConformerIdx === idx
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>{cf.label}</span>
                <span>ΔE {cf.deltaEnergyKcal.toFixed(2)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Element CPK Legend (bottom-left compact) */}
      {elementsPresent.length > 0 && dockOpen && (
        <div className="hidden sm:flex flex-wrap gap-2 absolute bottom-20 left-3 px-2.5 py-1.5 rounded-md border border-slate-300/50 dark:border-slate-700/80 bg-white/90 dark:bg-[#0F1623]/90 text-[11px] font-mono">
          {elementsPresent.map((sym) => {
            const el = getElement(sym);
            return (
              <span key={sym} className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: el.cpkHex }} />
                {sym}
              </span>
            );
          })}
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (solid rgba, zero backdrop-filter) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
        <button
          onClick={() => setDockOpen((v) => !v)}
          className="flex items-center gap-1 px-3 py-1 mb-1 text-[11px] font-medium rounded-md border border-slate-300/70 dark:border-slate-700 bg-white/95 dark:bg-[#0F1623]/95 text-slate-700 dark:text-slate-300 hover:text-teal-500"
        >
          {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          {dockOpen ? t.viewer3d.hideControls : t.viewer3d.showControls}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300/70 dark:border-slate-700 bg-white/95 dark:bg-[#0F1623]/95">
            {(
              [
                ['ball_stick', t.viewer3d.ballStick],
                ['space_fill', t.viewer3d.spaceFill],
                ['stick', t.viewer3d.stick],
                ['wireframe', t.viewer3d.wireframe],
                ['surface', t.viewer3d.surface],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setMode(key)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === key
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}

            <span className="h-4 w-px bg-slate-300 dark:bg-slate-700 mx-1 hidden sm:inline-block" />

            <button
              onClick={() => setAutoSpin((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md whitespace-nowrap shrink-0 ${
                autoSpin ? 'bg-teal-600/20 text-teal-600 dark:text-teal-300' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t.viewer3d.autoSpin}
            </button>

            {onRunFFOpt && (
              <button
                onClick={onRunFFOpt}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                FF Opt
              </button>
            )}

            {molecule && (
              <button
                onClick={() => {
                  const list = generateConformers(molecule, 4);
                  setConformers(list);
                  setActiveConformerIdx(0);
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md whitespace-nowrap shrink-0 ${
                  conformers.length > 0
                    ? 'bg-teal-600/20 text-teal-600 dark:text-teal-300'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                {language === 'ru' ? 'Конформеры' : 'Conformers'}
              </button>
            )}

            <button
              onClick={handleResetCamera}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              title={t.viewer3d.resetCamera}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {selectedAtomIds.length > 0 && (
              <button
                onClick={() => setSelectedAtomIds([])}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md text-rose-500 hover:bg-rose-500/10 whitespace-nowrap shrink-0"
                title={t.viewer3d.clearSelection}
              >
                <X className="w-3.5 h-3.5" />
                {selectedAtomIds.length}
              </button>
            )}

            <button
              onClick={handleExportPng}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {mode === 'surface' ? <Download className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
              {t.viewer3d.exportPng}
            </button>

            {molecule && (
              <>
                <button
                  onClick={handleExportXyz}
                  className="flex items-center gap-1 px-2 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  title={language === 'ru' ? 'Экспорт активного конформера в XYZ' : 'Export active conformer as XYZ'}
                >
                  <Download className="w-3 h-3" />
                  XYZ
                </button>
                <button
                  onClick={handleExportPdb}
                  className="flex items-center gap-1 px-2 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  title={language === 'ru' ? 'Экспорт активного конформера в PDB' : 'Export active conformer as PDB'}
                >
                  <Download className="w-3 h-3" />
                  PDB
                </button>
              </>
            )}
          </div>
        )}
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 text-center hidden md:block">
          {t.viewer3d.measureHint}
        </div>
      </div>
    </div>
  );
}
