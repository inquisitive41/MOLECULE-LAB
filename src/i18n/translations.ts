import type { Language, NavSection } from '../../shared/types.ts';

export interface Translations {
  appName: string;
  nav: Record<NavSection, string>;
  common: {
    search: string;
    save: string;
    cancel: string;
    delete: string;
    export: string;
    import: string;
    reset: string;
    apply: string;
    run: string;
    add: string;
    close: string;
    copy: string;
    copied: string;
    loading: string;
    noData: string;
    selectMolecule: string;
    activeProject: string;
    openIn2D: string;
    openIn3D: string;
    addToCompare: string;
    inComparison: string;
    molecules: string;
    candidates: string;
    jobs: string;
    warnings: string;
    status: string;
    method: string;
    source: string;
    uncertainty: string;
    unit: string;
    value: string;
    notComputed: string;
    insufficientData: string;
    calculated: string;
    estimated: string;
    externalApi: string;
    blocked: string;
    valid: string;
    invalid: string;
    refresh: string;
  };
  inspector: {
    title: string;
    formula: string;
    mw: string;
    logP: string;
    tpsa: string;
    hbd: string;
    hba: string;
    rotBonds: string;
    rings: string;
    solubility: string;
    qed: string;
    lipinski: string;
    veber: string;
    safetyStatus: string;
    valenceStatus: string;
    provenance: string;
    quickActions: string;
    runFFOpt: string;
    generateAnalogues: string;
    noSelection: string;
  };
  dashboard: {
    title: string;
    subtitle: string;
    totalMolecules: string;
    validStructures: string;
    activeJobs: string;
    qualifiedCandidates: string;
    mwDistribution: string;
    logPTpsaScatter: string;
    optimizationProgress: string;
    paretoPreview: string;
    recentProjects: string;
    recentJobs: string;
    safetySummary: string;
    noOptYet: string;
    runOptimizationCta: string;
  };
  search: {
    title: string;
    subtitle: string;
    localTab: string;
    pubchemTab: string;
    chemblTab: string;
    importTab: string;
    queryPlaceholder: string;
    modeName: string;
    modeSmiles: string;
    modeFormula: string;
    modeCid: string;
    filters: string;
    savedProfiles: string;
    saveProfile: string;
    addToProject: string;
    added: string;
    importLabel: string;
    importBtn: string;
    safetyNotice: string;
  };
  designer: {
    title: string;
    subtitle: string;
    toolSelect: string;
    toolAtom: string;
    toolBond: string;
    toolDelete: string;
    toolCharge: string;
    rings: string;
    autoLayout: string;
    undo: string;
    redo: string;
    clear: string;
    saveToProject: string;
    sendTo3D: string;
    smilesInput: string;
    loadSmiles: string;
    valenceValid: string;
    valenceError: string;
    moleculeName: string;
  };
  viewer3d: {
    title: string;
    ballStick: string;
    spaceFill: string;
    stick: string;
    wireframe: string;
    surface: string;
    exportPng: string;
    resetCamera: string;
    clearSelection: string;
    showControls: string;
    hideControls: string;
    measureHint: string;
    bondLength: string;
    bondAngle: string;
    dihedral: string;
    autoSpin: string;
  };
}

export const TRANSLATIONS: Record<Language, Translations> = {
  ru: {
    appName: 'MOLECULE LAB',
    nav: {
      dashboard: 'Обзор',
      search: 'Поиск молекул',
      designer: '2D-редактор',
      viewer3d: '3D-просмотр',
      properties: 'Анализ свойств',
      stability: 'Стабильность и токсичность',
      generation: 'Генерация структур',
      optimization: 'Оптимизация (NSGA-II)',
      compchem: 'Вычислительная химия',
      comparison: 'Сравнение',
      projects: 'Проекты',
      reports: 'Отчёты',
      database: 'База и задания',
      assistant: 'AI-ассистент',
      settings: 'Настройки',
    },
    common: {
      search: 'Поиск',
      save: 'Сохранить',
      cancel: 'Отмена',
      delete: 'Удалить',
      export: 'Экспорт',
      import: 'Импорт',
      reset: 'Сбросить',
      apply: 'Применить',
      run: 'Запустить',
      add: 'Добавить',
      close: 'Закрыть',
      copy: 'Копировать',
      copied: 'Скопировано',
      loading: 'Вычисление...',
      noData: 'Нет данных',
      selectMolecule: 'Выберите молекулу',
      activeProject: 'Активный проект',
      openIn2D: 'Открыть в 2D',
      openIn3D: 'Открыть в 3D',
      addToCompare: 'В сравнение',
      inComparison: 'В сравнении',
      molecules: 'молекул',
      candidates: 'кандидатов',
      jobs: 'заданий',
      warnings: 'предупреждений',
      status: 'Статус',
      method: 'Метод расчёта',
      source: 'Источник',
      uncertainty: 'Неопределённость',
      unit: 'Единицы',
      value: 'Значение',
      notComputed: 'Не вычислено',
      insufficientData: 'Недостаточно данных',
      calculated: 'Вычислено (граф)',
      estimated: 'Оценка (эвристика)',
      externalApi: 'Внешняя БД',
      blocked: 'Заблокировано',
      valid: 'Корректно',
      invalid: 'Ошибка валентности',
      refresh: 'Обновить',
    },
    inspector: {
      title: 'Инспектор структуры',
      formula: 'Формула',
      mw: 'Мол. масса',
      logP: 'LogP (оценка)',
      tpsa: 'TPSA',
      hbd: 'Доноры H-связи',
      hba: 'Акцепторы H-связи',
      rotBonds: 'Вращ. связи',
      rings: 'Кольца (аром.)',
      solubility: 'Раств. ESOL',
      qed: 'QED (оценка)',
      lipinski: 'Липински (RO5)',
      veber: 'Вебер',
      safetyStatus: 'Токс. скрининг',
      valenceStatus: 'Валентность',
      provenance: 'Происхождение',
      quickActions: 'Быстрые действия',
      runFFOpt: 'Оптимизировать 3D (FF)',
      generateAnalogues: 'Сгенерировать аналоги',
      noSelection: 'Выберите любую молекулу в таблице, поиске или редакторе.',
    },
    dashboard: {
      title: 'Научная сводка проекта',
      subtitle: 'Все показатели рассчитываются напрямую из молекулярного графа активного проекта и реальной очереди заданий.',
      totalMolecules: 'Всего молекул',
      validStructures: 'Валидных структур',
      activeJobs: 'Активные задания',
      qualifiedCandidates: 'Квалиф. кандидаты',
      mwDistribution: 'Распределение молекулярной массы (Da)',
      logPTpsaScatter: 'Химическое пространство: LogP vs TPSA',
      optimizationProgress: 'Сходимость оптимизации (NSGA-II)',
      paretoPreview: 'Фронт Парето (последний запуск)',
      recentProjects: 'Научные проекты',
      recentJobs: 'Последние задания',
      safetySummary: 'Сводка скрининга и стабильности',
      noOptYet: 'Запуски многокритериальной оптимизации ещё не выполнялись.',
      runOptimizationCta: 'Открыть оптимизацию',
    },
    search: {
      title: 'Поиск и импорт молекулярных структур',
      subtitle: 'Локальная фильтрация, живые запросы к PubChem PUG REST и ChEMBL REST, а также импорт SMILES / MOL / SDF.',
      localTab: 'Текущий проект',
      pubchemTab: 'PubChem API',
      chemblTab: 'ChEMBL API',
      importTab: 'Импорт файла / SMILES',
      queryPlaceholder: 'Название, формула, SMILES или CID...',
      modeName: 'Название',
      modeSmiles: 'SMILES',
      modeFormula: 'Формула',
      modeCid: 'CID',
      filters: 'Фильтры по свойствам',
      savedProfiles: 'Профили поиска',
      saveProfile: 'Сохранить профиль',
      addToProject: 'В проект',
      added: 'Добавлено',
      importLabel: 'Вставьте SMILES (по одному на строку), блок MOL/SDF или загрузите файл:',
      importBtn: 'Разобрать и добавить в проект',
      safetyNotice: 'Все импортируемые структуры автоматически проходят проверку на запрещённые классы веществ.',
    },
    designer: {
      title: 'Интерактивный 2D-редактор структур',
      subtitle: 'Создавайте и изменяйте молекулы с живой проверкой валентности, расчётом формулы и мгновенным переходом в 3D.',
      toolSelect: 'Выбор / перенос',
      toolAtom: 'Атом',
      toolBond: 'Связь',
      toolDelete: 'Удалить',
      toolCharge: 'Заряд ±',
      rings: 'Шаблоны колец',
      autoLayout: 'Авто-компоновка',
      undo: 'Отменить',
      redo: 'Повторить',
      clear: 'Очистить',
      saveToProject: 'Сохранить в проект',
      sendTo3D: 'Открыть в 3D',
      smilesInput: 'Загрузить из SMILES',
      loadSmiles: 'Построить',
      valenceValid: 'Валентности корректны',
      valenceError: 'Обнаружена ошибка валентности',
      moleculeName: 'Название соединения',
    },
    viewer3d: {
      title: '3D-визуализация молекулярной структуры',
      ballStick: 'Шары и стержни',
      spaceFill: 'Масштабная (CPK)',
      stick: 'Стержни',
      wireframe: 'Каркас',
      surface: 'Поверхность VdW',
      exportPng: 'Экспорт PNG',
      resetCamera: 'Сброс камеры',
      clearSelection: 'Сбросить выбор',
      showControls: 'Показать панель',
      hideControls: 'Скрыть панель',
      measureHint: 'Кликайте по атомам: 2 — длина связи (Å), 3 — угол (°), 4 — диэдральный угол (°).',
      bondLength: 'Расстояние',
      bondAngle: 'Валентный угол',
      dihedral: 'Диэдральный угол',
      autoSpin: 'Автовращение',
    },
  },
  en: {
    appName: 'MOLECULE LAB',
    nav: {
      dashboard: 'Dashboard',
      search: 'Molecular Search',
      designer: 'Structure Designer',
      viewer3d: '3D Viewer',
      properties: 'Property Analysis',
      stability: 'Stability & Toxicity',
      generation: 'Molecular Generation',
      optimization: 'Optimization Lab',
      compchem: 'Computational Chemistry',
      comparison: 'Comparison',
      projects: 'Projects',
      reports: 'Reports',
      database: 'Database & Jobs',
      assistant: 'AI Assistant',
      settings: 'Settings',
    },
    common: {
      search: 'Search',
      save: 'Save',
      cancel: 'Cancel',
      delete: 'Delete',
      export: 'Export',
      import: 'Import',
      reset: 'Reset',
      apply: 'Apply',
      run: 'Run',
      add: 'Add',
      close: 'Close',
      copy: 'Copy',
      copied: 'Copied',
      loading: 'Computing...',
      noData: 'No data',
      selectMolecule: 'Select a molecule',
      activeProject: 'Active Project',
      openIn2D: 'Open in 2D',
      openIn3D: 'Open in 3D',
      addToCompare: 'Compare',
      inComparison: 'In comparison',
      molecules: 'molecules',
      candidates: 'candidates',
      jobs: 'jobs',
      warnings: 'warnings',
      status: 'Status',
      method: 'Method',
      source: 'Source',
      uncertainty: 'Uncertainty',
      unit: 'Units',
      value: 'Value',
      notComputed: 'Not computed',
      insufficientData: 'Insufficient data',
      calculated: 'Calculated (graph)',
      estimated: 'Estimated (heuristic)',
      externalApi: 'External DB',
      blocked: 'Blocked',
      valid: 'Valid',
      invalid: 'Valence error',
      refresh: 'Refresh',
    },
    inspector: {
      title: 'Structure Inspector',
      formula: 'Formula',
      mw: 'Mol. Weight',
      logP: 'LogP (est.)',
      tpsa: 'TPSA',
      hbd: 'H-Bond Donors',
      hba: 'H-Bond Acceptors',
      rotBonds: 'Rotatable Bonds',
      rings: 'Rings (arom.)',
      solubility: 'ESOL logS',
      qed: 'QED (est.)',
      lipinski: 'Lipinski (RO5)',
      veber: 'Veber',
      safetyStatus: 'Toxicity Screen',
      valenceStatus: 'Valence',
      provenance: 'Provenance',
      quickActions: 'Quick Actions',
      runFFOpt: 'Optimize 3D (FF)',
      generateAnalogues: 'Generate Analogues',
      noSelection: 'Select any molecule in a table, search, or editor.',
    },
    dashboard: {
      title: 'Project Scientific Overview',
      subtitle: 'All metrics derive directly from the active project molecular graph dataset and live job queue.',
      totalMolecules: 'Total Molecules',
      validStructures: 'Valid Structures',
      activeJobs: 'Active Jobs',
      qualifiedCandidates: 'Qualified Candidates',
      mwDistribution: 'Molecular Weight Distribution (Da)',
      logPTpsaScatter: 'Chemical Space: LogP vs TPSA',
      optimizationProgress: 'Optimization Progress (NSGA-II)',
      paretoPreview: 'Pareto Front (latest run)',
      recentProjects: 'Research Projects',
      recentJobs: 'Recent Jobs',
      safetySummary: 'Safety & Stability Summary',
      noOptYet: 'No multi-objective optimization runs yet.',
      runOptimizationCta: 'Open Optimization Lab',
    },
    search: {
      title: 'Molecular Search & Import',
      subtitle: 'Local filtering, live PubChem PUG REST & ChEMBL REST queries, and SMILES / MOL / SDF import.',
      localTab: 'Active Project',
      pubchemTab: 'PubChem API',
      chemblTab: 'ChEMBL API',
      importTab: 'Import File / SMILES',
      queryPlaceholder: 'Name, formula, SMILES, or CID...',
      modeName: 'Name',
      modeSmiles: 'SMILES',
      modeFormula: 'Formula',
      modeCid: 'CID',
      filters: 'Property Filters',
      savedProfiles: 'Search Profiles',
      saveProfile: 'Save Profile',
      addToProject: 'Add to Project',
      added: 'Added',
      importLabel: 'Paste SMILES (one per line), MOL/SDF block, or load a local file:',
      importBtn: 'Parse & Add to Project',
      safetyNotice: 'All imported structures are automatically screened against restricted dual-use classes.',
    },
    designer: {
      title: 'Interactive 2D Structure Designer',
      subtitle: 'Build and edit molecular graphs with live valence checking, formula computation, and seamless 3D handoff.',
      toolSelect: 'Select / Move',
      toolAtom: 'Atom',
      toolBond: 'Bond',
      toolDelete: 'Delete',
      toolCharge: 'Charge ±',
      rings: 'Ring Templates',
      autoLayout: 'Auto-Layout',
      undo: 'Undo',
      redo: 'Redo',
      clear: 'Clear',
      saveToProject: 'Save to Project',
      sendTo3D: 'Open in 3D',
      smilesInput: 'Load from SMILES',
      loadSmiles: 'Build',
      valenceValid: 'Valences valid',
      valenceError: 'Valence error detected',
      moleculeName: 'Compound name',
    },
    viewer3d: {
      title: '3D Molecular Visualization',
      ballStick: 'Ball & Stick',
      spaceFill: 'Space Filling (CPK)',
      stick: 'Stick',
      wireframe: 'Wireframe',
      surface: 'VdW Surface',
      exportPng: 'Export PNG',
      resetCamera: 'Reset Camera',
      clearSelection: 'Clear Selection',
      showControls: 'Show Controls',
      hideControls: 'Hide Controls',
      measureHint: 'Click atoms to measure: 2 = bond length (Å), 3 = angle (°), 4 = dihedral (°).',
      bondLength: 'Distance',
      bondAngle: 'Bond angle',
      dihedral: 'Dihedral angle',
      autoSpin: 'Auto-rotate',
    },
  },
};
