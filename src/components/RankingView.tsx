import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Filter,
  Image as ImageIcon,
  MinusCircle,
  Pencil,
  Plus,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import {
  ActividadDiaria,
  BranchMetricSummary,
  DiaSemana,
  GastoYRefrendo,
  HorarioSucursalDia,
  LlamadaSucursal,
  MetaSucursal,
  RolUsuario,
  SectionId,
  Sucursal,
  TareaCatalogo,
  UsuarioControlOps,
} from '../types/controlops';
import {
  calcularPuntualidadEnvio,
  computeBranchSummaries,
  evaluarVencimientoActividad,
  extractHoraEnvioFromEvidenciaUrl,
  formatCurrencyClean,
  formatHora12h,
  formatMXN,
  formatPercent,
  getDiaSemanaFromDate,
  getLlamadaLocalDate,
  getMexicoNowParts,
  getMonthDateBounds,
  getTodayLocalYYYYMMDD,
  isLlamadaRealizadaRecord,
  matchesSucursalRecord,
  MEXICO_TIMEZONE,
  normalizeHHMM,
  parseMoneyInput,
  resolveDailyTasksForBranch,
  roundMoney2,
} from '../utils/calculations';
import { ServiceResult } from '../services/controlOpsService';

type RankingCriterion =
  | 'consolidado'
  | 'actividades'
  | 'gastos'
  | 'refrendos'
  | 'llamadas';

type PanelTabId = 'resumen' | 'validaciones' | 'avance' | 'por_sucursal';
type ValidacionFilter =
  | 'enviadas'
  | 'todas'
  | 'a_tiempo'
  | 'a_destiempo'
  | 'vencidas'
  | 'pendientes'
  | 'aprobadas'
  | 'observadas';
type EstadoPuntualidadDetalle =
  | 'a_tiempo'
  | 'a_destiempo'
  | 'vencida'
  | 'pendiente';

interface RankingViewProps {
  summaries: BranchMetricSummary[];
  selectedSucursalId: string;
  onSelectSucursal: (id: string) => void;
  onNavigateSection: (section: SectionId) => void;
  userRole?: RolUsuario;
  sucursales?: Sucursal[];
  llamadas?: LlamadaSucursal[];
  actividades?: ActividadDiaria[];
  gastosYRefrendos?: GastoYRefrendo[];
  horarios?: HorarioSucursalDia[];
  diaActivo?: DiaSemana;
  metas?: MetaSucursal[];
  tareasCatalogo?: TareaCatalogo[];
  usuarios?: UsuarioControlOps[];
  onUpdateActividad?: (updated: ActividadDiaria) => Promise<ServiceResult>;
  onSaveMeta?: (meta: MetaSucursal) => Promise<ServiceResult>;
  onSaveSucursal?: (suc: Sucursal, isNew?: boolean) => Promise<ServiceResult>;
  onCreateGastoORefrendo?: (nuevo: GastoYRefrendo) => Promise<ServiceResult>;
  onUpdateGastoORefrendo?: (updated: GastoYRefrendo) => Promise<ServiceResult>;
  onDeleteGastoORefrendo?: (registro: GastoYRefrendo) => Promise<void>;
}

const CRITERIA_TABS: { id: RankingCriterion; label: string }[] = [
  { id: 'consolidado', label: 'Vista Consolidada' },
  { id: 'actividades', label: 'Actividades' },
  { id: 'gastos', label: 'Gastos (Techo Máximo)' },
  { id: 'refrendos', label: 'Refrendos' },
  { id: 'llamadas', label: 'Llamadas' },
];

const MESES_OPTIONS = [
  { value: 'todos', label: 'Todos los meses' },
  { value: '01', label: 'Enero' },
  { value: '02', label: 'Febrero' },
  { value: '03', label: 'Marzo' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Mayo' },
  { value: '06', label: 'Junio' },
  { value: '07', label: 'Julio' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
];

export const RankingView: React.FC<RankingViewProps> = ({
  summaries,
  selectedSucursalId,
  onSelectSucursal,
  onNavigateSection,
  userRole = 'creador',
  sucursales = [],
  llamadas = [],
  actividades = [],
  gastosYRefrendos = [],
  horarios = [],
  diaActivo = 'lunes',
  metas = [],
  tareasCatalogo = [],
  usuarios = [],
  onUpdateActividad,
  onSaveMeta,
  onSaveSucursal,
  onCreateGastoORefrendo,
  onUpdateGastoORefrendo,
  onDeleteGastoORefrendo,
}) => {
  const isCreador = userRole === 'creador';
  const [todayStr, setTodayStr] = useState<string>(() =>
    getTodayLocalYYYYMMDD()
  );
  const [nowHHMM, setNowHHMM] = useState<string>(() => getMexicoNowParts().hhmm);
  const [expandedBranchId, setExpandedBranchId] = useState<string | null>(null);

  const [panelTab, setPanelTab] = useState<PanelTabId>('resumen');
  const [criterion, setCriterion] = useState<RankingCriterion>('consolidado');
  const [filterMes, setFilterMes] = useState<string>('todos');
  const [filterAnio, setFilterAnio] = useState<string>(() =>
    getTodayLocalYYYYMMDD().slice(0, 4)
  );
  const [filterCajera, setFilterCajera] = useState<string>('todas');
  const [fechaDesde, setFechaDesde] = useState<string>('');
  const [fechaHasta, setFechaHasta] = useState<string>('');
  const [callsPeriodMode, setCallsPeriodMode] = useState<'dia' | 'mes'>('dia');
  const [compDate, setCompDate] = useState<string>(() =>
    getTodayLocalYYYYMMDD()
  );
  const [compMonth, setCompMonth] = useState<string>(() =>
    getTodayLocalYYYYMMDD().slice(0, 7)
  );
  const [compUseCustomRange, setCompUseCustomRange] = useState<boolean>(false);
  const [compRangeDesde, setCompRangeDesde] = useState<string>(
    () => `${getTodayLocalYYYYMMDD().slice(0, 7)}-01`
  );
  const [compRangeHasta, setCompRangeHasta] = useState<string>(() =>
    getTodayLocalYYYYMMDD()
  );
  const [expandedRankingBranchId, setExpandedRankingBranchId] = useState<
    string | null
  >(null);
  const [validacionFecha, setValidacionFecha] = useState<string>(() =>
    getTodayLocalYYYYMMDD()
  );

  useEffect(() => {
    const syncToday = () => {
      const parts = getMexicoNowParts();
      const latest = parts.yyyyMmDd;
      setNowHHMM(parts.hhmm);
      setTodayStr((prev) => {
        if (prev !== latest) {
          setValidacionFecha((vf) => (vf === prev ? latest : vf));
          return latest;
        }
        return prev;
      });
    };
    const interval = window.setInterval(syncToday, 15000);
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', syncToday);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', syncToday);
    };
  }, []);

  const hasDateRange = Boolean(fechaDesde || fechaHasta);

  const [validacionFilter, setValidacionFilter] =
    useState<ValidacionFilter>('enviadas');
  const [obsDrafts, setObsDrafts] = useState<Record<string, string>>({});
  const [savingActId, setSavingActId] = useState<string | null>(null);
  const [validationFeedback, setValidationFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lightboxImg, setLightboxImg] = useState<{
    url: string;
    title: string;
    subtitle: string;
  } | null>(null);

  // Creator Direct Adjustment Modal state
  const [adjustModalBranchId, setAdjustModalBranchId] = useState<string | null>(
    null
  );
  const [adjustTab, setAdjustTab] = useState<'metas' | 'montos'>('metas');
  const [adjustMetaForm, setAdjustMetaForm] = useState({
    meta_llamadas_diarias: '30',
    meta_llamadas_mes: '1200',
    meta_actividades_diarias: '9',
    meta_refrendos_mensual: '40',
    techo_gasto_mensual: '0',
  });
  const [adjustRecordForm, setAdjustRecordForm] = useState({
    editingId: '' as string,
    tipo: 'Refrendo' as 'Refrendo' | 'Gasto',
    concepto: '',
    monto_real: '',
    presupuesto_limite: '0',
    cantidad_refrendos: '1',
    fecha: getTodayLocalYYYYMMDD(),
    notas: '',
  });
  const [targetAccumRefrendos, setTargetAccumRefrendos] = useState<string>('');
  const [targetAccumGastos, setTargetAccumGastos] = useState<string>('');
  const [adjustFeedback, setAdjustFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [savingAdjust, setSavingAdjust] = useState(false);

  const yearOptions = useMemo(() => {
    const curr = Number(todayStr.slice(0, 4)) || 2026;
    return ['todos', String(curr - 1), String(curr), String(curr + 1)];
  }, [todayStr]);

  const cajeraOptions = useMemo(() => {
    const names = new Set<string>();
    sucursales.forEach((s) => {
      if (s.activa && s.responsable_caja) names.add(s.responsable_caja);
    });
    usuarios.forEach((u) => {
      if (u.rol === 'cajera' && u.activo && u.nombre) names.add(u.nombre);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [sucursales, usuarios]);

  const activeSummaries = useMemo(() => {
    const hasCustomFilter =
      filterMes !== 'todos' ||
      filterAnio !== 'todos' ||
      filterCajera !== 'todas' ||
      hasDateRange ||
      callsPeriodMode === 'mes';

    const monthPrefix =
      filterAnio !== 'todos' && filterMes !== 'todos'
        ? `${filterAnio}-${filterMes}`
        : filterAnio !== 'todos'
          ? filterAnio
          : filterMes !== 'todos'
            ? `${todayStr.slice(0, 4)}-${filterMes}`
            : undefined;

    const baseList =
      hasCustomFilter && sucursales.length > 0
        ? computeBranchSummaries(
            sucursales,
            llamadas,
            actividades,
            gastosYRefrendos,
            horarios,
            diaActivo,
            metas,
            tareasCatalogo,
            {
              monthPrefix,
              cajeraNombre: filterCajera,
              fechaDesde: fechaDesde || undefined,
              fechaHasta: fechaHasta || undefined,
              callsPeriodMode,
            }
          )
        : summaries;

    if (selectedSucursalId !== 'todas') {
      return baseList.filter((s) => s.sucursal.id === selectedSucursalId);
    }
    return baseList;
  }, [
    filterMes,
    filterAnio,
    filterCajera,
    hasDateRange,
    fechaDesde,
    fechaHasta,
    callsPeriodMode,
    todayStr,
    sucursales,
    llamadas,
    actividades,
    gastosYRefrendos,
    horarios,
    diaActivo,
    metas,
    tareasCatalogo,
    summaries,
    selectedSucursalId,
  ]);

  const totals = useMemo(() => {
    const totalLlamadas = activeSummaries.reduce(
      (acc, s) => acc + s.llamadasRegistradas,
      0
    );
    const metaLlamadas = activeSummaries.reduce((acc, s) => acc + s.metaLlamadas, 0);
    const totalRefrendos = activeSummaries.reduce(
      (acc, s) => acc + s.refrendosRealizados,
      0
    );
    const metaRefrendos = roundMoney2(
      activeSummaries.reduce((acc, s) => acc + s.refrendosMeta, 0)
    );
    const montoRefrendos = roundMoney2(
      activeSummaries.reduce((acc, s) => acc + s.montoRefrendos, 0)
    );
    const totalGastosReal = roundMoney2(
      activeSummaries.reduce((acc, s) => acc + s.gastoRealTotal, 0)
    );
    const totalGastosTecho = roundMoney2(
      activeSummaries.reduce((acc, s) => acc + s.gastoPresupuestoTotal, 0)
    );
    const hasMonetaryRefrendoMeta = activeSummaries.some(
      (s) => s.refrendosMeta >= 500
    );
    const excedidas = activeSummaries.filter((s) => s.excedioPresupuesto).length;
    const enAlertaPreventiva = activeSummaries.filter(
      (s) => s.alertaPreventivaPresupuesto
    ).length;
    const dentroLimite = activeSummaries.length - excedidas;
    const totalActividadesCompletadas = activeSummaries.reduce(
      (acc, s) => acc + s.actividadesCompletadas,
      0
    );
    const totalActividadesAsignadas = activeSummaries.reduce(
      (acc, s) => acc + s.actividadesTotal,
      0
    );
    const promedioActividades =
      totalActividadesAsignadas > 0
        ? (totalActividadesCompletadas / totalActividadesAsignadas) * 100
        : 0;

    return {
      totalLlamadas,
      metaLlamadas,
      totalRefrendos,
      metaRefrendos,
      montoRefrendos,
      totalGastosReal,
      totalGastosTecho,
      hasMonetaryRefrendoMeta,
      excedidas,
      enAlertaPreventiva,
      dentroLimite,
      totalActividadesCompletadas,
      totalActividadesAsignadas,
      promedioActividades,
    };
  }, [activeSummaries]);

  const dailyComplianceRows = useMemo(() => {
    const targetDate = validacionFecha || todayStr;
    const targetDia = getDiaSemanaFromDate(targetDate);
    const activeSucs = activeSummaries.map((s) => s.sucursal);

    const rows: {
      actividad: ActividadDiaria;
      puntualidad: NonNullable<ActividadDiaria['puntualidad']>;
      estadoPuntualidad: EstadoPuntualidadDetalle;
      horaEnvio: string | null;
      validacion: NonNullable<ActividadDiaria['validacion_admin']>;
      horaLimiteEfectiva: string | null;
      hasSubmission: boolean;
    }[] = [];

    for (const suc of activeSucs) {
      const branchCajera = usuarios.find(
        (u) => u.rol === 'cajera' && u.activo && u.sucursal_id === suc.id
      );
      const horarioSuc = horarios.find(
        (h) => h.sucursal_id === suc.id && h.dia === targetDia
      );
      const resolved = resolveDailyTasksForBranch(
        suc,
        tareasCatalogo,
        actividades,
        targetDia,
        targetDate,
        branchCajera
          ? { id: branchCajera.id, nombre: branchCajera.nombre }
          : { nombre: suc.responsable_caja }
      );

      for (const act of resolved) {
        if (filterCajera !== 'todas') {
          const normFilter = filterCajera.trim().toLowerCase();
          const cajName = (
            act.cajera_nombre ||
            act.responsable ||
            suc.responsable_caja ||
            ''
          )
            .trim()
            .toLowerCase();
          if (cajName !== normFilter) continue;
        }
        const horaEnvio =
          normalizeHHMM(act.hora_completada) ||
          extractHoraEnvioFromEvidenciaUrl(act.evidencia_url) ||
          null;
        const actWithRealHora: ActividadDiaria = {
          ...act,
          hora_completada: horaEnvio,
        };
        const evalInfo = evaluarVencimientoActividad(
          actWithRealHora,
          horarioSuc,
          nowHHMM
        );
        const effSinLimite = Boolean(
          act.sin_horario_limite || evalInfo.horaLimite === null
        );
        const effLimite = effSinLimite ? null : evalInfo.horaLimite;
        const hasSubmission =
          act.estatus === 'Completada' ||
          act.estatus === 'Observada' ||
          Boolean(act.evidencia_url);

        const puntualidad: NonNullable<ActividadDiaria['puntualidad']> =
          hasSubmission
            ? horaEnvio
              ? calcularPuntualidadEnvio(
                  act.estatus === 'Pendiente' ? 'Completada' : act.estatus,
                  horaEnvio,
                  effLimite,
                  effSinLimite
                )
              : act.puntualidad === 'A destiempo' ||
                  act.puntualidad === 'Sin horario límite'
                ? effSinLimite || !effLimite
                  ? 'Sin horario límite'
                  : act.puntualidad
                : calcularPuntualidadEnvio(
                    act.estatus === 'Pendiente' ? 'Completada' : act.estatus,
                    null,
                    effLimite,
                    effSinLimite
                  )
            : 'Pendiente';

        let estadoPuntualidad: EstadoPuntualidadDetalle;
        if (hasSubmission) {
          estadoPuntualidad =
            puntualidad === 'A destiempo' ? 'a_destiempo' : 'a_tiempo';
        } else if (targetDate < todayStr) {
          estadoPuntualidad = !effSinLimite && effLimite ? 'vencida' : 'pendiente';
        } else if (targetDate > todayStr) {
          estadoPuntualidad = 'pendiente';
        } else {
          estadoPuntualidad = evalInfo.vencidaPorHora ? 'vencida' : 'pendiente';
        }

        const validacion: NonNullable<ActividadDiaria['validacion_admin']> =
          act.validacion_admin ||
          (act.estatus === 'Observada' ? 'Rechazada' : 'Pendiente');

        rows.push({
          actividad: actWithRealHora,
          puntualidad,
          estadoPuntualidad,
          horaEnvio,
          validacion,
          horaLimiteEfectiva: effLimite,
          hasSubmission,
        });
      }
    }

    return rows;
  }, [
    validacionFecha,
    todayStr,
    nowHHMM,
    activeSummaries,
    usuarios,
    horarios,
    tareasCatalogo,
    actividades,
    filterCajera,
  ]);

  const evidenceSummaryCounts = useMemo(() => {
    const total = dailyComplianceRows.length;
    const enviadas = dailyComplianceRows.filter((r) => r.hasSubmission).length;
    const aTiempo = dailyComplianceRows.filter(
      (r) => r.estadoPuntualidad === 'a_tiempo'
    ).length;
    const aDestiempo = dailyComplianceRows.filter(
      (r) => r.estadoPuntualidad === 'a_destiempo'
    ).length;
    const vencidas = dailyComplianceRows.filter(
      (r) => r.estadoPuntualidad === 'vencida'
    ).length;
    const pendientes = dailyComplianceRows.filter(
      (r) => r.estadoPuntualidad === 'pendiente'
    ).length;
    const porValidar = dailyComplianceRows.filter(
      (r) => r.hasSubmission && r.validacion === 'Pendiente'
    ).length;
    const aprobadas = dailyComplianceRows.filter(
      (r) => r.validacion === 'Aprobada'
    ).length;
    const observadas = dailyComplianceRows.filter(
      (r) => r.actividad.estatus === 'Observada' || r.validacion === 'Rechazada'
    ).length;
    return {
      total,
      enviadas,
      aTiempo,
      aDestiempo,
      vencidas,
      pendientes,
      porValidar,
      aprobadas,
      observadas,
    };
  }, [dailyComplianceRows]);

  const filteredValidationRows = useMemo(() => {
    return dailyComplianceRows.filter((r) => {
      switch (validacionFilter) {
        case 'enviadas':
          return r.hasSubmission;
        case 'a_tiempo':
          return r.estadoPuntualidad === 'a_tiempo';
        case 'a_destiempo':
          return r.estadoPuntualidad === 'a_destiempo';
        case 'vencidas':
          return r.estadoPuntualidad === 'vencida';
        case 'pendientes':
          return r.estadoPuntualidad === 'pendiente';
        case 'aprobadas':
          return r.validacion === 'Aprobada';
        case 'observadas':
          return (
            r.actividad.estatus === 'Observada' || r.validacion === 'Rechazada'
          );
        case 'todas':
        default:
          return true;
      }
    });
  }, [dailyComplianceRows, validacionFilter]);

  const branchComplianceStats = useMemo(() => {
    return activeSummaries.map((s) => {
      const sucRows = dailyComplianceRows.filter(
        (r) => r.actividad.sucursal_id === s.sucursal.id
      );
      const total = sucRows.length;
      const completadas = sucRows.filter(
        (r) => r.actividad.estatus === 'Completada'
      ).length;
      const enviadas = sucRows.filter((r) => r.hasSubmission).length;
      const aTiempo = sucRows.filter(
        (r) => r.estadoPuntualidad === 'a_tiempo'
      ).length;
      const aDestiempo = sucRows.filter(
        (r) => r.estadoPuntualidad === 'a_destiempo'
      ).length;
      const vencidas = sucRows.filter(
        (r) => r.estadoPuntualidad === 'vencida'
      ).length;
      const pendientes = sucRows.filter(
        (r) => r.estadoPuntualidad === 'pendiente'
      ).length;
      const aprobadas = sucRows.filter(
        (r) => r.validacion === 'Aprobada'
      ).length;
      const observadas = sucRows.filter(
        (r) =>
          r.actividad.estatus === 'Observada' || r.validacion === 'Rechazada'
      ).length;
      return {
        summary: s,
        rows: sucRows,
        total,
        completadas,
        enviadas,
        aTiempo,
        aDestiempo,
        vencidas,
        pendientes,
        aprobadas,
        observadas,
      };
    });
  }, [activeSummaries, dailyComplianceRows]);

  const expandedBranchStat = useMemo(
    () =>
      expandedBranchId
        ? branchComplianceStats.find(
            (st) => st.summary.sucursal.id === expandedBranchId
          ) ?? null
        : null,
    [branchComplianceStats, expandedBranchId]
  );

  const handleValidateEvidence = async (
    act: ActividadDiaria,
    decision: 'Aprobada' | 'Rechazada'
  ) => {
    if (!onUpdateActividad) return;
    setSavingActId(act.id);
    setValidationFeedback(null);
    const obsText = (obsDrafts[act.id] ?? act.observaciones ?? '').trim();
    const next: ActividadDiaria = {
      ...act,
      estatus: decision === 'Aprobada' ? 'Completada' : 'Observada',
      validacion_admin: decision,
      observaciones: obsText,
    };
    const res = await onUpdateActividad(next);
    setSavingActId(null);
    if (!res.ok) {
      setValidationFeedback({
        type: 'error',
        message:
          res.error ||
          `No se pudo guardar la validación de "${act.titulo}" en Supabase.`,
      });
      return;
    }
    setValidationFeedback({
      type: 'success',
      message:
        decision === 'Aprobada'
          ? `Evidencia "${act.titulo}" (${act.sucursal_nombre}) validada correctamente.`
          : `Evidencia "${act.titulo}" (${act.sucursal_nombre}) marcada como Observada / Rechazada.`,
    });
  };

  const alertasRezago = useMemo(() => {
    const alerts: {
      id: string;
      sucursalId: string;
      sucursalNombre: string;
      cajera: string;
      tipo: string;
      detalle: string;
      severity: 'danger' | 'warn';
      targetSection: SectionId;
    }[] = [];

    for (const item of activeSummaries) {
      if (item.excedioPresupuesto) {
        alerts.push({
          id: `alert-gasto-${item.sucursal.id}`,
          sucursalId: item.sucursal.id,
          sucursalNombre: item.sucursal.nombre,
          cajera: item.sucursal.responsable_caja,
          tipo: 'Techo de gasto excedido',
          detalle: `Excedido por: +${formatMXN(item.excesoDinero, 2)} (${formatPercent(item.pctUsoPresupuesto, 1)} del techo)`,
          severity: 'danger',
          targetSection: 'gastos',
        });
      } else if (item.alertaPreventivaPresupuesto) {
        const disponible = roundMoney2(
          Math.max(0, item.gastoPresupuestoTotal - item.gastoRealTotal)
        );
        alerts.push({
          id: `alert-gasto-prev-${item.sucursal.id}`,
          sucursalId: item.sucursal.id,
          sucursalNombre: item.sucursal.nombre,
          cajera: item.sucursal.responsable_caja,
          tipo: 'Alerta preventiva gasto (≥85%)',
          detalle: `${formatMXN(item.gastoRealTotal, 2)} / ${formatMXN(item.gastoPresupuestoTotal, 2)} (${formatPercent(item.pctUsoPresupuesto, 1)}) · Disponible: ${formatMXN(disponible, 2)}`,
          severity: 'warn',
          targetSection: 'gastos',
        });
      }
      if (item.actividadesVencidas > 0) {
        alerts.push({
          id: `alert-act-${item.sucursal.id}`,
          sucursalId: item.sucursal.id,
          sucursalNombre: item.sucursal.nombre,
          cajera: item.sucursal.responsable_caja,
          tipo: 'Actividades fuera de horario',
          detalle: `${item.actividadesVencidas} actividad(es) vencida(s) ${hasDateRange ? 'en el rango' : 'hoy'} sin evidencia`,
          severity: 'danger',
          targetSection: 'actividades',
        });
      }
      if (item.pctLlamadas < 50) {
        alerts.push({
          id: `alert-ll-${item.sucursal.id}`,
          sucursalId: item.sucursal.id,
          sucursalNombre: item.sucursal.nombre,
          cajera: item.sucursal.responsable_caja,
          tipo: 'Rezago en llamadas',
          detalle: `${item.llamadasRegistradas}/${item.metaLlamadas} marcaciones (${formatPercent(item.pctLlamadas, 0)})`,
          severity: 'warn',
          targetSection: 'llamadas',
        });
      }
      if (item.pctRefrendos < 50 && item.refrendosMeta > 0) {
        const faltante = roundMoney2(Math.max(0, item.refrendosMeta - item.montoRefrendos));
        alerts.push({
          id: `alert-ref-${item.sucursal.id}`,
          sucursalId: item.sucursal.id,
          sucursalNombre: item.sucursal.nombre,
          cajera: item.sucursal.responsable_caja,
          tipo: 'Rezago en refrendos',
          detalle: `${formatMXN(item.montoRefrendos, 2)} / ${formatMXN(item.refrendosMeta, 2)} (${formatPercent(item.pctRefrendos, 0)}) · Faltan ${formatMXN(faltante, 2)}`,
          severity: 'warn',
          targetSection: 'refrendos',
        });
      }
    }

    return alerts;
  }, [activeSummaries, hasDateRange]);

  const sortSummariesByCriterion = (
    list: BranchMetricSummary[],
    activeCrit: RankingCriterion
  ): BranchMetricSummary[] => {
    const copy = [...list];
    copy.sort((a, b) => {
      switch (activeCrit) {
        case 'actividades':
          return b.pctActividades - a.pctActividades;
        case 'gastos': {
          // Mejor disciplina primero: quienes están dentro del límite antes que quienes excedieron,
          // y ordenados por menor porcentaje de uso del techo presupuestal.
          if (a.excedioPresupuesto !== b.excedioPresupuesto) {
            return a.excedioPresupuesto ? 1 : -1;
          }
          if (Math.abs(a.pctUsoPresupuesto - b.pctUsoPresupuesto) > 0.001) {
            return a.pctUsoPresupuesto - b.pctUsoPresupuesto;
          }
          return a.gastoRealTotal - b.gastoRealTotal;
        }
        case 'refrendos':
          if (Math.abs(b.pctRefrendos - a.pctRefrendos) > 0.001) {
            return b.pctRefrendos - a.pctRefrendos;
          }
          return b.montoRefrendos - a.montoRefrendos;
        case 'llamadas':
          if (Math.abs(b.pctLlamadas - a.pctLlamadas) > 0.001) {
            return b.pctLlamadas - a.pctLlamadas;
          }
          return b.llamadasRegistradas - a.llamadasRegistradas;
        case 'consolidado':
        default:
          return b.puntajeGlobal - a.puntajeGlobal;
      }
    });
    return copy;
  };

  const sortedSummaries = useMemo(
    () => sortSummariesByCriterion(activeSummaries, criterion),
    [activeSummaries, criterion]
  );

  const comparativaPeriod = useMemo(() => {
    if (callsPeriodMode === 'dia') {
      const exactDay = compDate || todayStr;
      return {
        mode: 'dia' as const,
        start: exactDay,
        end: exactDay,
        isSingleDay: true,
        monthPrefix: undefined as string | undefined,
        subtitle: `Mostrando acumulado real del día ${exactDay}`,
      };
    }

    if (compUseCustomRange) {
      const rawA = (compRangeDesde || compRangeHasta || `${compMonth || todayStr.slice(0, 7)}-01`).trim();
      const rawB = (compRangeHasta || compRangeDesde || todayStr).trim();
      const start = rawA <= rawB ? rawA : rawB;
      const end = rawA <= rawB ? rawB : rawA;
      return {
        mode: 'mes' as const,
        start,
        end,
        isSingleDay: start === end,
        monthPrefix: undefined as string | undefined,
        subtitle: `Mostrando acumulado real del ${start} al ${end}`,
      };
    }

    const ym = compMonth || todayStr.slice(0, 7);
    const bounds = getMonthDateBounds(ym);
    return {
      mode: 'mes' as const,
      start: bounds.start,
      end: bounds.end,
      isSingleDay: false,
      monthPrefix: ym,
      subtitle: `Mostrando acumulado real del ${bounds.start} al ${bounds.end}`,
    };
  }, [
    callsPeriodMode,
    compDate,
    compMonth,
    compUseCustomRange,
    compRangeDesde,
    compRangeHasta,
    todayStr,
  ]);

  const comparativaSummaries = useMemo(() => {
    const sourceList =
      sucursales.length > 0
        ? computeBranchSummaries(
            sucursales,
            llamadas,
            actividades,
            gastosYRefrendos,
            horarios,
            comparativaPeriod.isSingleDay
              ? getDiaSemanaFromDate(comparativaPeriod.start)
              : diaActivo,
            metas,
            tareasCatalogo,
            {
              monthPrefix: comparativaPeriod.monthPrefix,
              cajeraNombre: filterCajera,
              fechaDesde: comparativaPeriod.start,
              fechaHasta: comparativaPeriod.end,
              callsPeriodMode: comparativaPeriod.mode,
            }
          )
        : activeSummaries;

    if (selectedSucursalId !== 'todas') {
      return sourceList.filter((s) => s.sucursal.id === selectedSucursalId);
    }
    return sourceList;
  }, [
    sucursales,
    llamadas,
    actividades,
    gastosYRefrendos,
    horarios,
    comparativaPeriod,
    diaActivo,
    metas,
    tareasCatalogo,
    filterCajera,
    selectedSucursalId,
    activeSummaries,
  ]);

  const sortedComparativaSummaries = useMemo(
    () => sortSummariesByCriterion(comparativaSummaries, criterion),
    [comparativaSummaries, criterion]
  );

  const expandedRankingBreakdown = useMemo(() => {
    if (!expandedRankingBranchId) return null;
    const summaryItem = comparativaSummaries.find(
      (s) => s.sucursal.id === expandedRankingBranchId
    );
    if (!summaryItem) return null;

    const suc = summaryItem.sucursal;
    const { start, end, isSingleDay } = comparativaPeriod;
    const cajeraFilterLower =
      filterCajera !== 'todas' ? filterCajera.trim().toLowerCase() : '';

    type DayAuditRow = {
      fecha: string;
      weekdayShort: string;
      llamadasRealizadas: number;
      llamadasVerificadas: number;
      actividadesCompletadas: number;
      actividadesTotal: number;
      gastosMonto: number;
      gastosMovs: number;
      refrendosMonto: number;
      refrendosMovs: number;
    };

    const dateSet = new Set<string>();
    if (isSingleDay) {
      dateSet.add(start);
    }

    const callsByDate = new Map<
      string,
      { realizadas: number; verificadas: number }
    >();
    for (const l of llamadas) {
      if (!matchesSucursalRecord(l, suc)) continue;
      if (
        cajeraFilterLower &&
        l.cajera_nombre.trim().toLowerCase() !== cajeraFilterLower &&
        suc.responsable_caja.trim().toLowerCase() !== cajeraFilterLower
      ) {
        continue;
      }
      const d = getLlamadaLocalDate(l);
      if (!d || d < start || d > end) continue;
      if (!isLlamadaRealizadaRecord(l)) continue;
      dateSet.add(d);
      const prev = callsByDate.get(d) || { realizadas: 0, verificadas: 0 };
      prev.realizadas += 1;
      if (l.estatus_auditoria === 'Verificada') prev.verificadas += 1;
      callsByDate.set(d, prev);
    }

    const gastosByDate = new Map<string, { monto: number; movs: number }>();
    const refrendosByDate = new Map<string, { monto: number; movs: number }>();
    for (const g of gastosYRefrendos) {
      if (!matchesSucursalRecord(g, suc)) continue;
      if (
        cajeraFilterLower &&
        g.responsable.trim().toLowerCase() !== cajeraFilterLower &&
        suc.responsable_caja.trim().toLowerCase() !== cajeraFilterLower
      ) {
        continue;
      }
      const d = (g.fecha || '').slice(0, 10);
      if (!d || d < start || d > end) continue;
      dateSet.add(d);
      if (g.tipo === 'Gasto') {
        const prev = gastosByDate.get(d) || { monto: 0, movs: 0 };
        prev.monto = roundMoney2(prev.monto + (Number(g.monto_real) || 0));
        prev.movs += 1;
        gastosByDate.set(d, prev);
      } else if (g.tipo === 'Refrendo') {
        const prev = refrendosByDate.get(d) || { monto: 0, movs: 0 };
        prev.monto = roundMoney2(prev.monto + (Number(g.monto_real) || 0));
        prev.movs += 1;
        refrendosByDate.set(d, prev);
      }
    }

    for (const a of actividades) {
      if (!matchesSucursalRecord(a, suc)) continue;
      const d = (a.fecha || '').slice(0, 10);
      if (!d || d < start || d > end || d > todayStr) continue;
      if (a.estatus === 'Completada' || a.estatus === 'Observada' || Boolean(a.evidencia_url)) {
        dateSet.add(d);
      }
    }

    const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));
    const rows: DayAuditRow[] = sortedDates.map((d) => {
      const [yy, mm, dd] = d.split('-').map(Number);
      const weekdayShort = new Date(
        Date.UTC(yy || 2026, (mm || 1) - 1, dd || 1, 12, 0, 0)
      )
        .toLocaleDateString('es-MX', {
          timeZone: MEXICO_TIMEZONE,
          weekday: 'short',
        })
        .replace('.', '');
      const resolvedActs =
        d <= todayStr
          ? resolveDailyTasksForBranch(
              suc,
              tareasCatalogo,
              actividades,
              getDiaSemanaFromDate(d),
              d
            )
          : [];
      const actComp = resolvedActs.filter((a) => a.estatus === 'Completada').length;
      const callInfo = callsByDate.get(d) || { realizadas: 0, verificadas: 0 };
      const gastoInfo = gastosByDate.get(d) || { monto: 0, movs: 0 };
      const refInfo = refrendosByDate.get(d) || { monto: 0, movs: 0 };
      return {
        fecha: d,
        weekdayShort,
        llamadasRealizadas: callInfo.realizadas,
        llamadasVerificadas: callInfo.verificadas,
        actividadesCompletadas: actComp,
        actividadesTotal: resolvedActs.length,
        gastosMonto: gastoInfo.monto,
        gastosMovs: gastoInfo.movs,
        refrendosMonto: refInfo.monto,
        refrendosMovs: refInfo.movs,
      };
    });

    return {
      summary: summaryItem,
      rows,
      totalLlamadas: rows.reduce((acc, r) => acc + r.llamadasRealizadas, 0),
      totalGastos: roundMoney2(rows.reduce((acc, r) => acc + r.gastosMonto, 0)),
      totalRefrendos: roundMoney2(
        rows.reduce((acc, r) => acc + r.refrendosMonto, 0)
      ),
    };
  }, [
    expandedRankingBranchId,
    comparativaSummaries,
    comparativaPeriod,
    filterCajera,
    llamadas,
    gastosYRefrendos,
    actividades,
    tareasCatalogo,
    todayStr,
  ]);

  const getChartValue = (
    s: BranchMetricSummary,
    periodSingleDay = comparativaPeriod.isSingleDay,
    periodStart = comparativaPeriod.start
  ) => {
    switch (criterion) {
      case 'actividades':
        return {
          pct: s.pctActividades,
          display:
            s.actividadesTotal > 0
              ? `${s.actividadesCompletadas}/${s.actividadesTotal} ${periodSingleDay ? `(${periodStart})` : 'en periodo'} (${formatPercent(s.pctActividades, 1)})`
              : '0/0 (Sin asignadas)',
          status:
            s.actividadesTotal === 0
              ? 'Sin asignadas'
              : s.pctActividades >= 100
                ? '100% completado'
                : s.pctActividades >= 80 && s.actividadesVencidas === 0
                  ? 'En avance'
                  : 'Pendiente',
          tone:
            s.actividadesTotal === 0
              ? 'warn'
              : s.pctActividades >= 100 ||
                  (s.pctActividades >= 80 && s.actividadesVencidas === 0)
                ? 'good'
                : 'warn',
        };
      case 'gastos': {
        const margen = roundMoney2(
          s.gastoPresupuestoTotal - s.gastoRealTotal
        );
        return {
          pct: Math.min(100, s.pctUsoPresupuesto),
          display: `${formatMXN(s.gastoRealTotal, 2)} / ${formatMXN(s.gastoPresupuestoTotal, 2)} (${formatPercent(s.pctUsoPresupuesto, 1)} del techo)`,
          status: s.excedioPresupuesto
            ? `Excedido por: +${formatMXN(s.excesoDinero, 2)}`
            : `Disponible: ${formatMXN(margen, 2)}`,
          tone: s.excedioPresupuesto
            ? 'danger'
            : s.alertaPreventivaPresupuesto
              ? 'warn'
              : 'good',
        };
      }
      case 'refrendos': {
        const diff = roundMoney2(s.montoRefrendos - s.refrendosMeta);
        return {
          pct: Math.min(100, s.pctRefrendos),
          display: `${formatMXN(s.montoRefrendos, 2)} / ${formatMXN(s.refrendosMeta, 2)} (${formatPercent(s.pctRefrendos, 1)})`,
          status:
            s.refrendosMeta > 0
              ? diff >= 0
                ? `Se pasó por +${formatMXN(diff, 2)}`
                : `Faltan ${formatMXN(Math.abs(diff), 2)}`
              : 'Sin meta',
          tone: diff >= 0 && s.refrendosMeta > 0 ? 'good' : 'warn',
        };
      }
      case 'llamadas': {
        const diffLlamadas = s.llamadasRegistradas - s.metaLlamadas;
        return {
          pct: Math.min(100, s.pctLlamadas),
          display: isCreador
            ? `${s.llamadasRegistradas.toLocaleString('es-MX')} / ${s.metaLlamadas.toLocaleString('es-MX')} llamadas (${formatPercent(s.pctLlamadas, 1)}) · ${s.llamadasVerificadas} verif.`
            : `${s.llamadasRegistradas.toLocaleString('es-MX')} / ${s.metaLlamadas.toLocaleString('es-MX')} llamadas (${formatPercent(s.pctLlamadas, 1)})`,
          status:
            s.metaLlamadas > 0
              ? diffLlamadas >= 0
                ? `Superó por +${diffLlamadas.toLocaleString('es-MX')} llamadas`
                : `Faltan ${Math.abs(diffLlamadas).toLocaleString('es-MX')} llamadas`
              : 'En progreso',
          tone: diffLlamadas >= 0 && s.metaLlamadas > 0 ? 'good' : 'warn',
        };
      }
      case 'consolidado':
      default:
        return {
          pct: s.puntajeGlobal,
          display: `${s.puntajeGlobal} pts`,
          status: s.excedioPresupuesto
            ? 'Techo excedido'
            : s.puntajeGlobal >= 75
              ? 'En meta'
              : 'Requiere atención',
          tone: s.excedioPresupuesto
            ? 'danger'
            : s.puntajeGlobal >= 75
              ? 'good'
              : 'warn',
        };
    }
  };

  return (
    <div className="space-y-6">
      {/* Panel de control Navigation Tabs + Filters Bar */}
      <section className="bg-white rounded-2xl border border-[#EAE3F5] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5B21B6]">
            <Filter className="h-4 w-4 text-[#DB2777]" />
            <span>Panel de control · Filtros</span>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F0FC] rounded-xl">
            {(
              [
                { id: 'resumen', label: 'Resumen' },
                {
                  id: 'validaciones',
                  label:
                    evidenceSummaryCounts.porValidar > 0
                      ? `Validaciones (${evidenceSummaryCounts.porValidar})`
                      : `Validaciones (${evidenceSummaryCounts.enviadas})`,
                },
                { id: 'avance', label: 'Avance' },
                { id: 'por_sucursal', label: 'Por sucursal' },
              ] as { id: PanelTabId; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPanelTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  panelTab === tab.id
                    ? 'bg-white text-[#5B21B6] shadow-xs'
                    : 'text-[#6E5F87] hover:text-[#1F172B]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-2 border-t border-[#F1ECF9]">
          <select
            aria-label="Filtrar por mes"
            value={filterMes}
            onChange={(e) => {
              const nextMes = e.target.value;
              setFilterMes(nextMes);
              if (nextMes !== 'todos') {
                setFechaDesde('');
                setFechaHasta('');
                setCallsPeriodMode('mes');
                const yr = filterAnio !== 'todos' ? filterAnio : todayStr.slice(0, 4);
                setCompMonth(`${yr}-${nextMes}`);
                setCompUseCustomRange(false);
              } else if (!hasDateRange) {
                setCallsPeriodMode('dia');
              }
            }}
            className="px-3 py-2 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-medium text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
          >
            {MESES_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                Mes: {m.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por año"
            value={filterAnio}
            onChange={(e) => {
              const nextYr = e.target.value;
              setFilterAnio(nextYr);
              if (nextYr !== 'todos') {
                setFechaDesde('');
                setFechaHasta('');
                if (filterMes !== 'todos') {
                  setCompMonth(`${nextYr}-${filterMes}`);
                }
              }
            }}
            className="px-3 py-2 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-medium text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y === 'todos' ? 'Año: Todos' : `Año: ${y}`}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por sucursal"
            value={selectedSucursalId}
            onChange={(e) => onSelectSucursal(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-semibold text-[#5B21B6] focus:outline-none focus:border-[#7C3AED]"
          >
            <option value="todas">Sucursal: Todas</option>
            {sucursales
              .filter((s) => s.activa)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
          </select>

          <select
            aria-label="Filtrar por cajera"
            value={filterCajera}
            onChange={(e) => setFilterCajera(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-medium text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
          >
            <option value="todas">Cajera: Todas</option>
            {cajeraOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Fecha de cumplimiento y evidencias"
            value={validacionFecha}
            onChange={(e) => setValidacionFecha(e.target.value || todayStr)}
            className="px-3 py-2 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-mono-num text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
          />
        </div>

        {/* Date Range Selector (Desde — Hasta) & Creator Direct Adjust */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pt-2 border-t border-[#F1ECF9]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6]">
              <CalendarRange className="h-3.5 w-3.5 text-[#7C3AED]" />
              Rango de fechas:
            </span>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6E5F87]">
              <span>Desde</span>
              <input
                type="date"
                aria-label="Fecha desde"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-mono-num text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6E5F87]">
              <span>Hasta</span>
              <input
                type="date"
                aria-label="Fecha hasta"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-mono-num text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setFechaDesde(todayStr);
                setFechaHasta(todayStr);
                setFilterMes('todos');
                setCallsPeriodMode('dia');
                setCompDate(todayStr);
                setCompUseCustomRange(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors ${
                callsPeriodMode === 'dia' &&
                fechaDesde === todayStr &&
                fechaHasta === todayStr
                  ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                  : 'border-[#E6DDF5] bg-[#FAF8FC] hover:bg-[#F3ECFC] text-[#5B21B6]'
              }`}
            >
              Día (Hoy)
            </button>
            <button
              type="button"
              onClick={() => {
                setFechaDesde(`${todayStr.slice(0, 7)}-01`);
                setFechaHasta(todayStr);
                setCallsPeriodMode('mes');
                setCompMonth(todayStr.slice(0, 7));
                setCompUseCustomRange(false);
              }}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold transition-colors ${
                callsPeriodMode === 'mes' &&
                (!hasDateRange ||
                  (fechaDesde === `${todayStr.slice(0, 7)}-01` &&
                    fechaHasta === todayStr))
                  ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                  : 'border-[#E6DDF5] bg-[#FAF8FC] hover:bg-[#F3ECFC] text-[#5B21B6]'
              }`}
            >
              Mes actual
            </button>
            {hasDateRange && (
              <button
                type="button"
                onClick={() => {
                  setFechaDesde('');
                  setFechaHasta('');
                  if (filterMes === 'todos') {
                    setCallsPeriodMode('dia');
                  }
                }}
                className="px-2.5 py-1.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] text-[11px] font-semibold text-[#BE123C]"
              >
                Limpiar rango
              </button>
            )}
          </div>

          {isCreador && activeSummaries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const targetSum =
                  selectedSucursalId !== 'todas'
                    ? activeSummaries.find(
                        (s) => s.sucursal.id === selectedSucursalId
                      ) || activeSummaries[0]
                    : activeSummaries[0];
                if (!targetSum) return;
                const m = metas.find(
                  (mt) => mt.sucursal_id === targetSum.sucursal.id
                );
                const dailyDefault =
                  m?.meta_llamadas_diarias ??
                  targetSum.sucursal.meta_llamadas_diarias ??
                  30;
                setAdjustFeedback(null);
                setAdjustTab(
                  criterion === 'gastos' || criterion === 'refrendos'
                    ? 'montos'
                    : 'metas'
                );
                setAdjustMetaForm({
                  meta_llamadas_diarias: String(dailyDefault),
                  meta_llamadas_mes: String(
                    m?.meta_llamadas_mes ??
                      targetSum.sucursal.meta_llamadas_mes ??
                      dailyDefault * 30
                  ),
                  meta_actividades_diarias: String(
                    m?.meta_actividades_diarias ??
                      targetSum.sucursal.meta_actividades_diarias ??
                      9
                  ),
                  meta_refrendos_mensual: String(
                    m?.meta_refrendos_mensual ??
                      targetSum.sucursal.meta_refrendos_mensual ??
                      40
                  ),
                  techo_gasto_mensual: String(
                    m?.techo_gasto_mensual ??
                      targetSum.sucursal.techo_gasto_mensual ??
                      0
                  ),
                });
                setTargetAccumRefrendos(String(targetSum.montoRefrendos));
                setTargetAccumGastos(String(targetSum.gastoRealTotal));
                setAdjustRecordForm({
                  editingId: '',
                  tipo: 'Refrendo',
                  concepto: '',
                  monto_real: '',
                  presupuesto_limite: String(targetSum.gastoPresupuestoTotal),
                  cantidad_refrendos: '1',
                  fecha: fechaHasta || todayStr,
                  notas: '',
                });
                setAdjustModalBranchId(targetSum.sucursal.id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white transition-colors self-start lg:self-auto"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Ajustar montos / metas
            </button>
          )}
        </div>
      </section>

      {/* Top Executive KPI Strip (shown in Resumen & Avance) */}
      {(panelTab === 'resumen' || panelTab === 'avance') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#EAE3F5] p-5">
          <p className="text-xs font-medium text-[#7A6B93]">
            {hasDateRange
              ? 'Cumplimiento de actividades (rango)'
              : 'Cumplimiento real de actividades hoy'}
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold text-[#1F172B] tabular-nums">
              {formatPercent(totals.promedioActividades, 1)}
            </span>
            <span className="font-mono-num text-xs text-[#6E5F87]">
              {totals.totalActividadesCompletadas}/
              {totals.totalActividadesAsignadas} {hasDateRange ? 'rango' : 'hoy'}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#EAE3F5] p-5">
          <p className="text-xs font-medium text-[#7A6B93]">
            Techo de gasto por sucursal
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-display text-2xl font-bold text-[#1F172B] tabular-nums">
              {totals.dentroLimite}/{activeSummaries.length}
            </span>
            <div className="text-right">
              <span
                className={`block text-xs font-medium ${
                  totals.excedidas > 0
                    ? 'text-[#BE123C]'
                    : totals.enAlertaPreventiva > 0
                      ? 'text-[#B45309]'
                      : 'text-[#15803D]'
                }`}
              >
                {totals.excedidas > 0 && totals.enAlertaPreventiva > 0
                  ? `${totals.excedidas} excedieron · ${totals.enAlertaPreventiva} ≥85%`
                  : totals.excedidas > 0
                    ? `${totals.excedidas} excedieron techo`
                    : totals.enAlertaPreventiva > 0
                      ? `${totals.enAlertaPreventiva} en preventiva (≥85%)`
                      : 'Todas dentro del límite'}
              </span>
              <span className="font-mono-num text-[11px] text-[#6E5F87]">
                {formatMXN(totals.totalGastosReal, 2)} /{' '}
                {formatMXN(totals.totalGastosTecho, 2)}
              </span>
            </div>
          </div>
          {totals.totalGastosTecho > 0 && (() => {
            const diffGasto = roundMoney2(
              totals.totalGastosTecho - totals.totalGastosReal
            );
            return (
              <p
                className={`mt-1 text-[11px] font-mono-num font-semibold ${
                  diffGasto < 0 ? 'text-[#BE123C]' : 'text-[#15803D]'
                }`}
              >
                {diffGasto < 0
                  ? `Excedido por: +${formatMXN(Math.abs(diffGasto), 2)}`
                  : `Disponible: ${formatMXN(diffGasto, 2)}`}
              </p>
            );
          })()}
        </div>

        <div className="bg-white rounded-2xl border border-[#EAE3F5] p-5">
          <p className="text-xs font-medium text-[#7A6B93]">
            Refrendos acumulados
          </p>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-display text-xl sm:text-2xl font-bold text-[#1F172B] tabular-nums truncate">
              {formatMXN(totals.montoRefrendos, 2)}
            </span>
            <span className="font-mono-num text-xs font-medium text-[#6D28D9] shrink-0">
              Meta {formatMXN(totals.metaRefrendos, 2)}
            </span>
          </div>
          {totals.metaRefrendos > 0 && (() => {
            const diffTotal = roundMoney2(totals.montoRefrendos - totals.metaRefrendos);
            return (
              <p
                className={`mt-1 text-[11px] font-mono-num font-semibold ${
                  diffTotal >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {diffTotal >= 0
                  ? `Se pasó por +${formatMXN(diffTotal, 2)}`
                  : `Faltan ${formatMXN(Math.abs(diffTotal), 2)}`}
              </p>
            );
          })()}
        </div>

        <div className="bg-white rounded-2xl border border-[#EAE3F5] p-5">
          <p className="text-xs font-medium text-[#7A6B93]">
            {callsPeriodMode === 'mes'
              ? 'Avance mensual de llamadas'
              : hasDateRange && !(fechaDesde === todayStr && fechaHasta === todayStr)
                ? 'Avance de llamadas (rango)'
                : 'Avance diario de llamadas'}
          </p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold text-[#1F172B] tabular-nums">
              {totals.totalLlamadas.toLocaleString('es-MX')}
              <span className="text-sm font-normal text-[#8B7CA5]">
                /{totals.metaLlamadas.toLocaleString('es-MX')}
              </span>
            </span>
            <span className="text-xs text-[#DB2777] font-medium tabular-nums">
              {formatPercent(
                totals.metaLlamadas > 0
                  ? (totals.totalLlamadas / totals.metaLlamadas) * 100
                  : 0,
                1
              )}
            </span>
          </div>
          {totals.metaLlamadas > 0 && (() => {
            const diffLlam = totals.totalLlamadas - totals.metaLlamadas;
            return (
              <p
                className={`mt-1 text-[11px] font-mono-num font-semibold ${
                  diffLlam >= 0 ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {diffLlam >= 0
                  ? `Superó por +${diffLlam.toLocaleString('es-MX')} llamadas`
                  : `Faltan ${Math.abs(diffLlam).toLocaleString('es-MX')} llamadas`}
              </p>
            );
          })()}
        </div>
      </div>
      )}

      {/* Real-time Lag Alerts Block (shown in Resumen) */}
      {panelTab === 'resumen' && (
      <section className="bg-white rounded-2xl border border-[#EAE3F5] p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#DB2777]" />
            <h2 className="font-display text-base font-bold text-[#1F172B]">
              Alertas de rezago en tiempo real
            </h2>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
              alertasRezago.length > 0
                ? 'bg-[#FFF1F2] text-[#BE123C]'
                : 'bg-[#F0FDF4] text-[#15803D]'
            }`}
          >
            {alertasRezago.length > 0
              ? `${alertasRezago.length} alerta(s) activa(s)`
              : 'Sin rezagos críticos'}
          </span>
        </div>

        {alertasRezago.length === 0 ? (
          <p className="text-xs text-[#6E5F87]">
            Todas las sucursales filtradas se encuentran dentro de sus rangos operativos esperados.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-64 overflow-y-auto pr-1">
            {alertasRezago.slice(0, 12).map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={() => {
                  onSelectSucursal(alert.sucursalId);
                  onNavigateSection(alert.targetSection);
                }}
                className={`text-left rounded-xl border p-3.5 transition-colors hover:shadow-xs ${
                  alert.severity === 'danger'
                    ? 'bg-[#FFF1F2]/70 border-[#FECDD3] hover:bg-[#FFF1F2]'
                    : 'bg-[#FFFBEB]/80 border-[#FDE68A] hover:bg-[#FFFBEB]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1F172B] truncate">
                    {alert.sucursalNombre}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                      alert.severity === 'danger'
                        ? 'bg-white text-[#BE123C]'
                        : 'bg-white text-[#B45309]'
                    }`}
                  >
                    {alert.tipo}
                  </span>
                </div>
                <p className="text-[11px] text-[#55476E] mt-1">{alert.detalle}</p>
                <p className="text-[11px] text-[#8B7CA5] mt-0.5 truncate">
                  Cajera: {alert.cajera}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
      )}

      {/* Comparative Criterion Selector & Bar Comparison (Resumen & Por sucursal) */}
      {(panelTab === 'resumen' || panelTab === 'por_sucursal') && (
      <section className="bg-white rounded-2xl border border-[#EAE3F5] p-5 md:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#1F172B]">
              Comparativa de sucursales (mayor a menor)
            </h2>
            <p className="text-xs text-[#7A6B93] mt-0.5">
              {criterion === 'gastos'
                ? 'Ordenadas de mejor disciplina presupuestal (bajo techo máximo) a mayor sobrecosto.'
                : criterion === 'actividades'
                  ? 'Porcentaje real calculado dinámicamente sobre las actividades del periodo consultado.'
                  : criterion === 'llamadas'
                    ? callsPeriodMode === 'mes'
                      ? 'Ranking por Mes: acumulado estricto de llamadas realizadas en el periodo vs meta_llamadas_mes.'
                      : 'Ranking por Día: llamadas realizadas en la fecha exacta vs meta_llamadas_diarias.'
                    : 'Ordenadas de mayor a menor desempeño según el indicador seleccionado.'}
            </p>
          </div>

          <div
            className="flex flex-wrap items-center gap-1 p-1 bg-[#F5F0FC] rounded-xl"
            role="tablist"
            aria-label="Criterio de ranking"
          >
            {CRITERIA_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={criterion === tab.id}
                onClick={() => setCriterion(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  criterion === tab.id
                    ? 'bg-white text-[#5B21B6] shadow-xs'
                    : 'text-[#6E5F87] hover:text-[#1F172B]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Strict Date / Month / Custom Range Picker inside Comparativa de sucursales */}
        <div className="rounded-xl border border-[#EFE9F8] bg-[#FAF8FC] px-3.5 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className="flex items-center gap-1 p-1 bg-white border border-[#E6DDF5] rounded-xl"
              role="group"
              aria-label="Periodo de comparativa"
            >
              <button
                type="button"
                onClick={() => {
                  setCallsPeriodMode('dia');
                  setCompUseCustomRange(false);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  callsPeriodMode === 'dia'
                    ? 'bg-[#7C3AED] text-white shadow-xs'
                    : 'text-[#5B21B6] hover:bg-[#F3ECFC]'
                }`}
              >
                Ranking por Día
              </button>
              <button
                type="button"
                onClick={() => setCallsPeriodMode('mes')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  callsPeriodMode === 'mes'
                    ? 'bg-[#DB2777] text-white shadow-xs'
                    : 'text-[#5B21B6] hover:bg-[#F3ECFC]'
                }`}
              >
                Ranking por Mes
              </button>
            </div>

            {callsPeriodMode === 'dia' ? (
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E]">
                  <span>Fecha exacta:</span>
                  <input
                    type="date"
                    aria-label="Fecha exacta de comparativa"
                    value={compDate}
                    onChange={(e) => setCompDate(e.target.value || todayStr)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num font-semibold text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                  />
                </label>
                {compDate !== todayStr && (
                  <button
                    type="button"
                    onClick={() => setCompDate(todayStr)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white hover:bg-[#F3ECFC] text-[11px] font-semibold text-[#5B21B6]"
                  >
                    Hoy
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {!compUseCustomRange ? (
                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E]">
                    <span>Mes y año:</span>
                    <input
                      type="month"
                      aria-label="Mes y año de comparativa"
                      value={compMonth}
                      onChange={(e) =>
                        setCompMonth(e.target.value || todayStr.slice(0, 7))
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num font-semibold text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                    />
                  </label>
                ) : (
                  <>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E]">
                      <span>Desde:</span>
                      <input
                        type="date"
                        aria-label="Comparativa fecha desde"
                        value={compRangeDesde}
                        onChange={(e) =>
                          setCompRangeDesde(e.target.value || `${compMonth}-01`)
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num font-semibold text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E]">
                      <span>Hasta:</span>
                      <input
                        type="date"
                        aria-label="Comparativa fecha hasta"
                        value={compRangeHasta}
                        onChange={(e) =>
                          setCompRangeHasta(e.target.value || todayStr)
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num font-semibold text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                      />
                    </label>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (!compUseCustomRange) {
                      const bounds = getMonthDateBounds(compMonth || todayStr.slice(0, 7));
                      setCompRangeDesde(bounds.start);
                      setCompRangeHasta(
                        compMonth === todayStr.slice(0, 7) ? todayStr : bounds.end
                      );
                    }
                    setCompUseCustomRange((prev) => !prev);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                    compUseCustomRange
                      ? 'border-[#7C3AED] bg-[#7C3AED] text-white'
                      : 'border-[#E6DDF5] bg-white hover:bg-[#F3ECFC] text-[#5B21B6]'
                  }`}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  {compUseCustomRange ? 'Usar mes completo' : 'Rango personalizado'}
                </button>
              </div>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E6DDF5] text-[11px] font-semibold text-[#5B21B6] font-mono-num self-start xl:self-auto">
            <Clock className="h-3.5 w-3.5 text-[#DB2777] shrink-0" />
            <span>{comparativaPeriod.subtitle}</span>
          </div>
        </div>

        {/* Clean Visual Bars with Clickable Day-by-Day Audited Breakdown */}
        <div className="space-y-3 pt-1">
          {sortedComparativaSummaries.map((item, idx) => {
            const metric = getChartValue(item);
            const isExpanded = expandedRankingBranchId === item.sucursal.id;

            const barColor =
              metric.tone === 'danger'
                ? 'bg-[#E11D48]'
                : metric.tone === 'warn'
                  ? 'bg-[#D97706]'
                  : criterion === 'gastos'
                    ? 'bg-gradient-to-r from-[#34D399] to-[#16A34A]'
                    : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]';

            return (
              <div
                key={item.sucursal.id}
                className={`rounded-xl border transition-colors ${
                  isExpanded
                    ? 'bg-[#FAF5FF] border-[#7C3AED]'
                    : 'bg-[#FCFAFE] border-[#EFE9F8] hover:border-[#D8CCF0]'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedRankingBranchId((prev) =>
                      prev === item.sucursal.id ? null : item.sucursal.id
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedRankingBranchId((prev) =>
                        prev === item.sucursal.id ? null : item.sucursal.id
                      );
                    }
                  }}
                  className="p-3.5 cursor-pointer"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`font-mono-num text-xs font-semibold w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                          idx === 0
                            ? 'bg-[#FDF2F8] text-[#BE185D]'
                            : 'bg-[#F3ECFC] text-[#5B21B6]'
                        }`}
                      >
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <span className="text-sm font-semibold text-[#1F172B]">
                          {item.sucursal.nombre}
                        </span>
                        <span className="text-xs text-[#7A6B93] ml-2">
                          · {item.sucursal.responsable_caja}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs shrink-0">
                      <span className="font-mono-num font-medium text-[#1F172B]">
                        {metric.display}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          metric.tone === 'danger'
                            ? 'text-[#BE123C]'
                            : metric.tone === 'warn'
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                        }`}
                      >
                        {metric.tone === 'danger' ? (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        ) : metric.tone === 'warn' ? (
                          <MinusCircle className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {metric.status}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6D28D9]">
                        {isExpanded ? (
                          <>
                            Ocultar días
                            <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Ver días
                            <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="h-2.5 w-full rounded-full bg-[#EFE9F8] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{
                        width: `${metric.pct <= 0 ? 0 : Math.max(3, Math.min(100, metric.pct))}%`,
                      }}
                    />
                  </div>
                </div>

                {isExpanded &&
                  expandedRankingBreakdown &&
                  expandedRankingBreakdown.summary.sucursal.id === item.sucursal.id && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="border-t border-[#E6DDF5] bg-white rounded-b-xl px-4 py-3.5 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-[#1F172B]">
                            Desglose auditado día por día — {item.sucursal.nombre}
                          </p>
                          <p className="text-[11px] text-[#7A6B93] font-mono-num">
                            Periodo consultado: {comparativaPeriod.start} al{' '}
                            {comparativaPeriod.end}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectSucursal(
                              selectedSucursalId === item.sucursal.id
                                ? 'todas'
                                : item.sucursal.id
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E6DDF5] bg-[#FAF8FC] hover:bg-[#F3ECFC] text-[11px] font-semibold text-[#5B21B6] self-start sm:self-auto"
                        >
                          {selectedSucursalId === item.sucursal.id
                            ? 'Ver todas las sucursales'
                            : 'Enfocar sucursal en panel'}
                        </button>
                      </div>

                      {expandedRankingBreakdown.rows.length === 0 ? (
                        <p className="text-xs text-[#7A6B93] py-2">
                          Sin llamadas ni movimientos registrados entre{' '}
                          {comparativaPeriod.start} y {comparativaPeriod.end}.
                        </p>
                      ) : (
                        <>
                          <div className="overflow-x-auto rounded-lg border border-[#EFE9F8]">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-[#FAF8FC] border-b border-[#EFE9F8] text-[11px] font-semibold text-[#6E5F87]">
                                  <th className="py-2 px-3">Fecha</th>
                                  <th className="py-2 px-3 text-right">
                                    Llamadas realizadas
                                  </th>
                                  <th className="py-2 px-3 text-right">
                                    Actividades
                                  </th>
                                  <th className="py-2 px-3 text-right">
                                    Refrendos ($)
                                  </th>
                                  <th className="py-2 px-3 text-right">
                                    Gastos ($)
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#F3EEF9] font-mono-num">
                                {expandedRankingBreakdown.rows.map((dayRow) => (
                                  <tr
                                    key={dayRow.fecha}
                                    className="hover:bg-[#FCFAFE]"
                                  >
                                    <td className="py-2 px-3 text-[#1F172B] font-semibold">
                                      {dayRow.fecha}{' '}
                                      <span className="font-sans font-normal text-[#8B7CA5] capitalize">
                                        ({dayRow.weekdayShort})
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-right text-[#5B21B6] font-semibold">
                                      {dayRow.llamadasRealizadas} llamadas
                                      {isCreador && dayRow.llamadasVerificadas > 0
                                        ? ` (${dayRow.llamadasVerificadas} verif.)`
                                        : ''}
                                    </td>
                                    <td className="py-2 px-3 text-right text-[#1F172B]">
                                      {dayRow.actividadesTotal > 0
                                        ? `${dayRow.actividadesCompletadas}/${dayRow.actividadesTotal}`
                                        : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-right text-[#15803D]">
                                      {formatMXN(dayRow.refrendosMonto, 2)}
                                      {dayRow.refrendosMovs > 0
                                        ? ` (${dayRow.refrendosMovs})`
                                        : ''}
                                    </td>
                                    <td className="py-2 px-3 text-right text-[#BE123C]">
                                      {formatMXN(dayRow.gastosMonto, 2)}
                                      {dayRow.gastosMovs > 0
                                        ? ` (${dayRow.gastosMovs})`
                                        : ''}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="bg-[#FAF5FF] border-t border-[#E6DDF5] font-mono-num font-bold text-[#1F172B]">
                                  <td className="py-2 px-3 font-sans">
                                    Total comprobado ({expandedRankingBreakdown.rows.length}{' '}
                                    día(s))
                                  </td>
                                  <td className="py-2 px-3 text-right text-[#5B21B6]">
                                    {expandedRankingBreakdown.totalLlamadas.toLocaleString(
                                      'es-MX'
                                    )}{' '}
                                    llamadas
                                  </td>
                                  <td className="py-2 px-3 text-right">
                                    {item.actividadesCompletadas}/
                                    {item.actividadesTotal}
                                  </td>
                                  <td className="py-2 px-3 text-right text-[#15803D]">
                                    {formatMXN(
                                      expandedRankingBreakdown.totalRefrendos,
                                      2
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right text-[#BE123C]">
                                    {formatMXN(
                                      expandedRankingBreakdown.totalGastos,
                                      2
                                    )}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </>
                      )}
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      </section>
      )}

      {/* Avance Detallado de Cumplimiento y Puntualidad (Avance & Resumen) */}
      {(panelTab === 'avance' || panelTab === 'resumen') && (
        <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F1ECF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#1F172B]">
                Avance diario de actividades y puntualidad ({validacionFecha})
              </h2>
              <p className="text-xs text-[#7A6B93] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>
                  {evidenceSummaryCounts.enviadas} de {evidenceSummaryCounts.total}{' '}
                  actividades enviadas ·
                </span>
                <span className="font-semibold text-[#15803D]">
                  {evidenceSummaryCounts.aTiempo} a tiempo
                </span>
                <span>·</span>
                <span className="font-semibold text-[#C2410C]">
                  {evidenceSummaryCounts.aDestiempo} a destiempo
                </span>
                <span>·</span>
                <span className="font-semibold text-[#BE123C]">
                  {evidenceSummaryCounts.vencidas} vencidas
                </span>
                <span>·</span>
                <span className="font-semibold text-[#55476E]">
                  {evidenceSummaryCounts.pendientes} pendientes
                </span>
                <span>·</span>
                <span className="font-semibold text-[#4338CA]">
                  {evidenceSummaryCounts.aprobadas} aprobadas
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPanelTab('validaciones')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#F3ECFC] text-[#5B21B6] hover:bg-[#E7DAFA] transition-colors self-start sm:self-auto"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Ir a Validaciones ({evidenceSummaryCounts.porValidar} por validar)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-5">
            {branchComplianceStats.map((st) => {
              const pctSent =
                st.total > 0 ? Math.round((st.enviadas / st.total) * 100) : 0;
              const isExpanded = expandedBranchId === st.summary.sucursal.id;
              return (
                <button
                  key={st.summary.sucursal.id}
                  type="button"
                  onClick={() =>
                    setExpandedBranchId((prev) =>
                      prev === st.summary.sucursal.id
                        ? null
                        : st.summary.sucursal.id
                    )
                  }
                  aria-expanded={isExpanded}
                  className={`text-left rounded-xl border p-4 space-y-2.5 transition-all cursor-pointer ${
                    isExpanded
                      ? 'border-[#7C3AED] bg-[#FAF5FF] ring-2 ring-[#C4B5FD]/60'
                      : 'border-[#EAE3F5] bg-[#FCFAFE] hover:border-[#C4B5FD] hover:bg-[#FAF7FE]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-xs font-bold text-[#1F172B] truncate">
                        {st.summary.sucursal.nombre}
                      </h3>
                      <p className="text-[11px] text-[#7A6B93] truncate">
                        Cajera: {st.summary.sucursal.responsable_caja}
                      </p>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-[#5B21B6] shrink-0">
                      {st.enviadas}/{st.total} ({pctSent}%)
                    </span>
                  </div>

                  <div className="h-2 rounded-full bg-[#EFE9F8] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]"
                      style={{ width: `${pctSent}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#15803D] font-semibold">
                      {st.aTiempo} a tiempo
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FFF7ED] text-[#C2410C] font-semibold">
                      {st.aDestiempo} a destiempo
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#FFF1F2] text-[#BE123C] font-semibold">
                      {st.vencidas} vencidas
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#F4F1FA] text-[#55476E] font-semibold">
                      {st.pendientes} pendientes
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#EEF2FF] text-[#4338CA] font-semibold">
                      {st.aprobadas} aprobadas
                    </span>
                    {st.observadas > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C] font-semibold">
                        {st.observadas} observadas
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1 text-[11px] font-medium text-[#6D28D9]">
                    <span>
                      {isExpanded
                        ? 'Ocultar desglose de actividades'
                        : `Ver detalle de las ${st.total} actividades`}
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {expandedBranchStat && (
            <div className="border-t border-[#EAE3F5] bg-[#FAF8FC] p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#1F172B]">
                    Detalle de puntualidad — {expandedBranchStat.summary.sucursal.nombre} ({validacionFecha})
                  </h3>
                  <p className="text-[11px] text-[#7A6B93] mt-0.5">
                    Cajera: {expandedBranchStat.summary.sucursal.responsable_caja} ·{' '}
                    <span className="font-semibold text-[#15803D]">
                      {expandedBranchStat.aTiempo} a tiempo
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-[#C2410C]">
                      {expandedBranchStat.aDestiempo} a destiempo
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-[#BE123C]">
                      {expandedBranchStat.vencidas} vencidas
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-[#55476E]">
                      {expandedBranchStat.pendientes} pendientes
                    </span>{' '}
                    ({expandedBranchStat.total} actividades)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedBranchId(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-[#E6DDF5] text-[#5B21B6] hover:bg-[#F3ECFC] self-start sm:self-auto"
                >
                  <X className="h-3.5 w-3.5" />
                  Cerrar detalle
                </button>
              </div>

              <div className="bg-white rounded-xl border border-[#EAE3F5] divide-y divide-[#F3EEF9] overflow-hidden">
                {expandedBranchStat.rows.map((row) => {
                  const statusBadge =
                    row.estadoPuntualidad === 'a_tiempo'
                      ? {
                          label:
                            row.puntualidad === 'Sin horario límite'
                              ? 'A tiempo (Sin límite)'
                              : 'A tiempo',
                          cls: 'bg-[#ECFDF5] text-[#15803D]',
                        }
                      : row.estadoPuntualidad === 'a_destiempo'
                        ? {
                            label: 'A destiempo',
                            cls: 'bg-[#FFF7ED] text-[#C2410C]',
                          }
                        : row.estadoPuntualidad === 'vencida'
                          ? {
                              label: 'Vencida',
                              cls: 'bg-[#FFF1F2] text-[#BE123C]',
                            }
                          : {
                              label: 'Pendiente',
                              cls: 'bg-[#F4F1FA] text-[#55476E]',
                            };

                  return (
                    <div
                      key={`${row.actividad.id}-${row.actividad.sucursal_id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#FCFAFE]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-[#1F172B]">
                            {row.actividad.titulo}
                          </span>
                          {row.validacion === 'Aprobada' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#EEF2FF] text-[#4338CA]">
                              Aprobada
                            </span>
                          )}
                          {(row.actividad.estatus === 'Observada' ||
                            row.validacion === 'Rechazada') && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FFF1F2] text-[#BE123C]">
                              Observada
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6E5F87] font-mono-num">
                          <span>
                            Límite:{' '}
                            <strong className="text-[#1F172B]">
                              {row.horaLimiteEfectiva
                                ? formatHora12h(row.horaLimiteEfectiva)
                                : 'Sin horario límite'}
                            </strong>
                          </span>
                          <span>
                            Foto subida:{' '}
                            <strong
                              className={
                                row.horaEnvio
                                  ? row.estadoPuntualidad === 'a_destiempo'
                                    ? 'text-[#C2410C]'
                                    : 'text-[#15803D]'
                                  : 'text-[#8B7CA5]'
                              }
                            >
                              {row.horaEnvio
                                ? formatHora12h(row.horaEnvio)
                                : row.hasSubmission
                                  ? 'Enviada (sin hora)'
                                  : 'Sin envío'}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {row.actividad.evidencia_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImg({
                                url: row.actividad.evidencia_url!,
                                title: row.actividad.titulo,
                                subtitle: `${expandedBranchStat.summary.sucursal.nombre} · ${expandedBranchStat.summary.sucursal.responsable_caja}`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E6DDF5] bg-[#FAF8FC] text-[11px] font-semibold text-[#5B21B6] hover:bg-[#F3ECFC]"
                          >
                            <Eye className="h-3 w-3" />
                            Ver foto
                          </button>
                        )}
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${statusBadge.cls}`}
                        >
                          {statusBadge.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Validaciones de Evidencias y Puntualidad (Validaciones & Resumen) */}
      {(panelTab === 'validaciones' || panelTab === 'resumen') && (
        <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F1ECF9] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#7C3AED]" />
                <h2 className="font-display text-base font-bold text-[#1F172B]">
                  Validación de evidencias y puntualidad ({validacionFecha})
                </h2>
              </div>
              <p className="text-xs text-[#7A6B93] mt-0.5">
                Revisa cada fotografía enviada por las sucursales, su hora de envío frente al límite activo (A tiempo / A destiempo / Vencida / Pendiente) y valida u observa.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'enviadas',
                    label: `Enviadas (${evidenceSummaryCounts.enviadas})`,
                  },
                  {
                    id: 'todas',
                    label: `Todas (${evidenceSummaryCounts.total})`,
                  },
                  {
                    id: 'a_tiempo',
                    label: `A tiempo (${evidenceSummaryCounts.aTiempo})`,
                  },
                  {
                    id: 'a_destiempo',
                    label: `A destiempo (${evidenceSummaryCounts.aDestiempo})`,
                  },
                  {
                    id: 'vencidas',
                    label: `Vencidas (${evidenceSummaryCounts.vencidas})`,
                  },
                  {
                    id: 'pendientes',
                    label: `Pendientes (${evidenceSummaryCounts.pendientes})`,
                  },
                  {
                    id: 'aprobadas',
                    label: `Aprobadas (${evidenceSummaryCounts.aprobadas})`,
                  },
                  {
                    id: 'observadas',
                    label: `Observadas (${evidenceSummaryCounts.observadas})`,
                  },
                ] as { id: ValidacionFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setValidacionFilter(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                    validacionFilter === f.id
                      ? 'bg-[#F3ECFC] border-[#C4B5FD] text-[#5B21B6]'
                      : 'bg-[#FAF8FC] border-[#EAE3F5] text-[#6E5F87] hover:text-[#1F172B]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {validationFeedback && (
            <div
              role="alert"
              className={`mx-5 mt-4 rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 border ${
                validationFeedback.type === 'error'
                  ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                  : 'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D]'
              }`}
            >
              <span>{validationFeedback.message}</span>
              <button
                type="button"
                onClick={() => setValidationFeedback(null)}
                className="font-bold underline shrink-0"
              >
                Cerrar
              </button>
            </div>
          )}

          {filteredValidationRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#7A6B93]">
              No hay evidencias o actividades que coincidan con el filtro seleccionado para {validacionFecha}.
            </div>
          ) : (
            <div className="divide-y divide-[#F3EEF9]">
              {filteredValidationRows.map(
                ({
                  actividad: act,
                  puntualidad,
                  estadoPuntualidad,
                  horaEnvio,
                  validacion,
                  horaLimiteEfectiva,
                  hasSubmission,
                }) => {
                  const isBusy = savingActId === act.id;
                  const draftValue =
                    obsDrafts[act.id] !== undefined
                      ? obsDrafts[act.id]
                      : act.observaciones || '';
                  return (
                    <div
                      key={`${act.id}-${act.sucursal_id}`}
                      className="p-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FCFAFE]"
                    >
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        {act.evidencia_url ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxImg({
                                url: act.evidencia_url!,
                                title: act.titulo,
                                subtitle: `${act.sucursal_nombre} · ${act.cajera_nombre || act.responsable}`,
                              })
                            }
                            className="relative h-16 w-16 rounded-xl overflow-hidden border border-[#E6DDF5] bg-[#FAF8FC] shrink-0 group"
                            title="Ampliar fotografía de evidencia"
                          >
                            <img
                              src={act.evidencia_url}
                              alt={`Evidencia de ${act.titulo}`}
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                            />
                            <span className="absolute inset-0 bg-[#1F172B]/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Eye className="h-4 w-4 text-white" />
                            </span>
                          </button>
                        ) : (
                          <div className="h-16 w-16 rounded-xl border border-dashed border-[#DDD4EE] bg-[#FAF8FC] flex items-center justify-center text-[#9D8FB5] shrink-0">
                            <ImageIcon className="h-5 w-5" />
                          </div>
                        )}

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[#1F172B]">
                              {act.titulo}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F3ECFC] text-[#5B21B6]">
                              {act.sucursal_nombre}
                            </span>
                            <span className="text-xs text-[#6E5F87]">
                              Cajera: {act.cajera_nombre || act.responsable}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF8FC] border border-[#EAE3F5] text-[#55476E] font-mono-num">
                              <Clock className="h-3 w-3 text-[#7C3AED]" />
                              {horaLimiteEfectiva
                                ? `Límite ${formatHora12h(horaLimiteEfectiva)}`
                                : 'Sin horario límite'}
                            </span>

                            {horaEnvio && (
                              <span className="font-mono-num text-[#55476E]">
                                Envío: <strong>{formatHora12h(horaEnvio)}</strong>
                              </span>
                            )}

                            <span
                              className={`px-2 py-0.5 rounded-md font-semibold ${
                                estadoPuntualidad === 'a_tiempo'
                                  ? puntualidad === 'Sin horario límite'
                                    ? 'bg-[#F3ECFC] text-[#5B21B6]'
                                    : 'bg-[#ECFDF5] text-[#15803D]'
                                  : estadoPuntualidad === 'a_destiempo'
                                    ? 'bg-[#FFF7ED] text-[#C2410C]'
                                    : estadoPuntualidad === 'vencida'
                                      ? 'bg-[#FFF1F2] text-[#BE123C]'
                                      : 'bg-[#F4F1FA] text-[#55476E]'
                              }`}
                            >
                              {estadoPuntualidad === 'a_tiempo'
                                ? puntualidad === 'Sin horario límite'
                                  ? 'Sin horario límite'
                                  : 'A tiempo'
                                : estadoPuntualidad === 'a_destiempo'
                                  ? 'A destiempo'
                                  : estadoPuntualidad === 'vencida'
                                    ? 'Vencida'
                                    : 'Pendiente'}
                            </span>

                            <span
                              className={`px-2 py-0.5 rounded-md font-semibold ${
                                validacion === 'Aprobada'
                                  ? 'bg-[#EEF2FF] text-[#4338CA]'
                                  : act.estatus === 'Observada' ||
                                      validacion === 'Rechazada'
                                    ? 'bg-[#FFF1F2] text-[#BE123C]'
                                    : hasSubmission
                                      ? 'bg-[#FEF9C3] text-[#A16207]'
                                      : 'bg-[#FAF8FC] text-[#8B7CA5]'
                              }`}
                            >
                              {validacion === 'Aprobada'
                                ? 'Validada'
                                : act.estatus === 'Observada' ||
                                    validacion === 'Rechazada'
                                  ? 'Observada / Rechazada'
                                  : hasSubmission
                                    ? 'Por validar'
                                    : 'Sin evidencia'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {isCreador && onUpdateActividad && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 lg:w-[420px] shrink-0">
                          <input
                            type="text"
                            value={draftValue}
                            onChange={(e) =>
                              setObsDrafts((prev) => ({
                                ...prev,
                                [act.id]: e.target.value,
                              }))
                            }
                            placeholder="Observación para la cajera..."
                            className="flex-1 px-3 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs text-[#1F172B] focus:outline-none focus:border-[#7C3AED] focus:bg-white"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy || !hasSubmission}
                              onClick={() =>
                                void handleValidateEvidence(act, 'Aprobada')
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#15803D] border border-[#A7F3D0] disabled:opacity-45"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Validar
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleValidateEvidence(act, 'Rechazada')
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#FFF1F2] hover:bg-[#FFE4E6] text-[#BE123C] border border-[#FECDD3] disabled:opacity-45"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Observar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          )}
        </section>
      )}

      {/* Consolidated Matrix Table (Resumen & Por sucursal) */}
      {(panelTab === 'resumen' || panelTab === 'por_sucursal') && (
      <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#F1ECF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[#DB2777]" />
            <h2 className="font-display text-base font-bold text-[#1F172B]">
              Tablero integral por sucursal
            </h2>
          </div>
          <p className="text-xs text-[#7A6B93]">
            Haz clic en una sucursal para enfocar sus módulos
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#F1ECF9] bg-[#FAF8FC] text-[12px] font-semibold text-[#6E5F87]">
                <th className="py-3 px-4">Posición / Sucursal</th>
                <th className="py-3 px-4 text-right">Actividades</th>
                <th className="py-3 px-4 text-right">Gasto vs Techo</th>
                <th className="py-3 px-4 text-right">Refrendos</th>
                <th className="py-3 px-4 text-right">Llamadas</th>
                <th className="py-3 px-4 text-right">Estado general</th>
                <th className="py-3 px-4 text-right">Detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EEF9] text-sm">
              {sortedSummaries.map((item, idx) => {
                const isSelected = selectedSucursalId === item.sucursal.id;
                return (
                  <tr
                    key={item.sucursal.id}
                    className={`transition-colors ${
                      isSelected ? 'bg-[#FAF5FF]' : 'hover:bg-[#FCFAFE]'
                    }`}
                  >
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <span className="font-mono-num text-xs font-semibold text-[#6D28D9] w-5">
                          {idx + 1}.
                        </span>
                        <div>
                          <div className="font-semibold text-[#1F172B]">
                            {item.sucursal.nombre}
                          </div>
                          <div className="text-xs text-[#7A6B93]">
                            {item.sucursal.ciudad} · {item.sucursal.responsable_caja}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-right tabular-nums">
                      <div className="font-mono-num font-medium text-[#1F172B]">
                        {item.actividadesCompletadas}/{item.actividadesTotal} (
                        {formatPercent(item.pctActividades, 1)})
                      </div>
                      <div
                        className={`text-xs ${
                          item.actividadesTotal === 0
                            ? 'text-[#8B7CA5]'
                            : item.actividadesVencidas > 0
                              ? 'text-[#BE123C]'
                              : item.pctActividades >= 100
                                ? 'text-[#15803D]'
                                : 'text-[#B45309]'
                        }`}
                      >
                        {item.actividadesTotal === 0
                          ? 'Sin actividades hoy'
                          : item.actividadesVencidas > 0
                            ? `${item.actividadesVencidas} fuera de horario`
                            : item.pctActividades >= 100
                              ? 'Completado 100%'
                              : 'En progreso'}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {(() => {
                        const margen = roundMoney2(
                          item.gastoPresupuestoTotal - item.gastoRealTotal
                        );
                        return (
                          <>
                            <div className="font-mono-num font-medium text-[#1F172B]">
                              {formatMXN(item.gastoRealTotal, 2)}
                              <span className="text-xs text-[#8B7CA5]">
                                {' '}
                                / {formatMXN(item.gastoPresupuestoTotal, 2)}
                              </span>
                            </div>
                            {item.excedioPresupuesto ? (
                              <div className="text-xs font-semibold text-[#BE123C]">
                                {formatPercent(item.pctUsoPresupuesto, 1)} · Excedido por: +
                                {formatMXN(item.excesoDinero, 2)}
                              </div>
                            ) : item.alertaPreventivaPresupuesto ? (
                              <div className="text-xs font-semibold text-[#B45309]">
                                {formatPercent(item.pctUsoPresupuesto, 1)} · Disponible:{' '}
                                {formatMXN(margen, 2)}
                              </div>
                            ) : (
                              <div className="text-xs font-medium text-[#15803D]">
                                {formatPercent(item.pctUsoPresupuesto, 1)} · Disponible:{' '}
                                {formatMXN(margen, 2)}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </td>

                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {(() => {
                        const diff = roundMoney2(
                          item.montoRefrendos - item.refrendosMeta
                        );
                        return (
                          <>
                            <div className="font-mono-num font-medium text-[#1F172B]">
                              {formatMXN(item.montoRefrendos, 2)} /{' '}
                              {formatMXN(item.refrendosMeta, 2)}
                            </div>
                            <div
                              className={`text-xs font-medium ${
                                diff >= 0 && item.refrendosMeta > 0
                                  ? 'text-[#15803D]'
                                  : 'text-[#B45309]'
                              }`}
                            >
                              {item.refrendosMeta > 0
                                ? `${formatPercent(item.pctRefrendos, 1)} · ${
                                    diff >= 0
                                      ? `Se pasó por +${formatMXN(diff, 2)}`
                                      : `Faltan ${formatMXN(Math.abs(diff), 2)}`
                                  }`
                                : 'Sin meta configurada'}
                            </div>
                          </>
                        );
                      })()}
                    </td>

                    <td className="py-3.5 px-4 text-right tabular-nums">
                      {(() => {
                        const diffLlam =
                          item.llamadasRegistradas - item.metaLlamadas;
                        return (
                          <>
                            <div className="font-mono-num font-medium text-[#1F172B]">
                              {item.llamadasRegistradas.toLocaleString('es-MX')}/
                              {item.metaLlamadas.toLocaleString('es-MX')} (
                              {formatPercent(item.pctLlamadas, 1)})
                            </div>
                            <div
                              className={`text-xs font-medium ${
                                diffLlam >= 0 && item.metaLlamadas > 0
                                  ? 'text-[#15803D]'
                                  : 'text-[#B45309]'
                              }`}
                            >
                              {item.metaLlamadas > 0
                                ? diffLlam >= 0
                                  ? `Superó por +${diffLlam.toLocaleString('es-MX')}`
                                  : `Faltan ${Math.abs(diffLlam).toLocaleString('es-MX')}`
                                : ''}
                              {isCreador
                                ? ` · ${item.llamadasVerificadas} verif.`
                                : ''}
                            </div>
                          </>
                        );
                      })()}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      {item.excedioPresupuesto ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#BE123C]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Techo excedido
                        </span>
                      ) : item.alertaPreventivaPresupuesto ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                          <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                          Preventiva gasto (≥85%)
                        </span>
                      ) : item.puntajeGlobal >= 75 ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          En meta ({item.puntajeGlobal} pts)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                          <MinusCircle className="h-3.5 w-3.5" />
                          Rezagada ({item.puntajeGlobal} pts)
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {isCreador && (
                          <button
                            type="button"
                            onClick={() => {
                              const m = metas.find(
                                (mt) => mt.sucursal_id === item.sucursal.id
                              );
                              const dailyDefault =
                                m?.meta_llamadas_diarias ??
                                item.sucursal.meta_llamadas_diarias ??
                                30;
                              setAdjustFeedback(null);
                              setAdjustTab('montos');
                              setAdjustMetaForm({
                                meta_llamadas_diarias: String(dailyDefault),
                                meta_llamadas_mes: String(
                                  m?.meta_llamadas_mes ??
                                    item.sucursal.meta_llamadas_mes ??
                                    dailyDefault * 30
                                ),
                                meta_actividades_diarias: String(
                                  m?.meta_actividades_diarias ??
                                    item.sucursal.meta_actividades_diarias ??
                                    9
                                ),
                                meta_refrendos_mensual: String(
                                  m?.meta_refrendos_mensual ??
                                    item.sucursal.meta_refrendos_mensual ??
                                    40
                                ),
                                techo_gasto_mensual: String(
                                  m?.techo_gasto_mensual ??
                                    item.sucursal.techo_gasto_mensual ??
                                    0
                                ),
                              });
                              setTargetAccumRefrendos(
                                String(item.montoRefrendos)
                              );
                              setTargetAccumGastos(String(item.gastoRealTotal));
                              setAdjustRecordForm({
                                editingId: '',
                                tipo: 'Refrendo',
                                concepto: '',
                                monto_real: '',
                                presupuesto_limite: String(
                                  item.gastoPresupuestoTotal
                                ),
                                cantidad_refrendos: '1',
                                fecha: fechaHasta || todayStr,
                                notas: '',
                              });
                              setAdjustModalBranchId(item.sucursal.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#5B21B6] bg-[#F3ECFC] hover:bg-[#E7DAFA] transition-colors"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Ajustar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onSelectSucursal(item.sucursal.id);
                            onNavigateSection(
                              item.excedioPresupuesto ? 'gastos' : 'llamadas'
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#6D28D9] hover:bg-[#F3ECFC] transition-colors whitespace-nowrap"
                        >
                          Auditar
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* Creator Direct Adjustment Modal (Metas, Techos & Acumulados/Montos) */}
      {isCreador && adjustModalBranchId && (() => {
        const branchSummary =
          activeSummaries.find((s) => s.sucursal.id === adjustModalBranchId) ||
          summaries.find((s) => s.sucursal.id === adjustModalBranchId);
        const branchObj =
          branchSummary?.sucursal ||
          sucursales.find((s) => s.id === adjustModalBranchId);
        if (!branchObj) return null;

        const activeFinanceMonthPrefix = hasDateRange
          ? ''
          : filterAnio !== 'todos' && filterMes !== 'todos'
            ? `${filterAnio}-${filterMes}`
            : filterMes !== 'todos'
              ? `${todayStr.slice(0, 4)}-${filterMes}`
              : filterAnio !== 'todos'
                ? filterAnio
                : todayStr.slice(0, 7);

        const defaultTargetFecha = fechaHasta
          ? fechaHasta
          : activeFinanceMonthPrefix.length === 7
            ? activeFinanceMonthPrefix === todayStr.slice(0, 7)
              ? todayStr
              : `${activeFinanceMonthPrefix}-01`
            : todayStr;

        const branchMovements = gastosYRefrendos
          .filter((r) => {
            if (!matchesSucursalRecord(r, branchObj)) return false;
            if (hasDateRange) {
              if (fechaDesde && (r.fecha || '') < fechaDesde) return false;
              if (fechaHasta && (r.fecha || '') > fechaHasta) return false;
              return true;
            }
            if (activeFinanceMonthPrefix) {
              return (r.fecha || '').startsWith(activeFinanceMonthPrefix);
            }
            return true;
          })
          .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

        const handleSaveBranchMetas = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!onSaveMeta || !onSaveSucursal) return;
          setSavingAdjust(true);
          setAdjustFeedback(null);
          try {
            const existingMeta = metas.find(
              (m) => m.sucursal_id === branchObj.id
            );
            const parsedDia = Math.max(
              0,
              Math.round(Number(adjustMetaForm.meta_llamadas_diarias) || 0)
            );
            const parsedMes = Math.max(
              0,
              Math.round(Number(adjustMetaForm.meta_llamadas_mes) || 0)
            );
            const nextMeta: MetaSucursal = {
              id: existingMeta?.id || `meta-${branchObj.id}`,
              sucursal_id: branchObj.id,
              meta_llamadas_diarias: parsedDia,
              meta_llamadas_mes: parsedMes,
              meta_actividades_diarias:
                Number(adjustMetaForm.meta_actividades_diarias) || 9,
              meta_refrendos_mensual: parseMoneyInput(
                adjustMetaForm.meta_refrendos_mensual
              ),
              techo_gasto_mensual: parseMoneyInput(
                adjustMetaForm.techo_gasto_mensual
              ),
            };
            const resM = await onSaveMeta(nextMeta);
            if (!resM.ok) {
              setAdjustFeedback({
                type: 'error',
                message: resM.error || 'No se pudo guardar en metas_sucursal.',
              });
              return;
            }
            const resS = await onSaveSucursal({
              ...branchObj,
              meta_llamadas_diarias: nextMeta.meta_llamadas_diarias,
              meta_llamadas_mes: nextMeta.meta_llamadas_mes,
              meta_actividades_diarias: nextMeta.meta_actividades_diarias,
              meta_refrendos_mensual: nextMeta.meta_refrendos_mensual,
              techo_gasto_mensual: nextMeta.techo_gasto_mensual,
            });
            if (!resS.ok) {
              setAdjustFeedback({
                type: 'error',
                message: resS.error || 'No se pudo guardar en sucursales_config.',
              });
              return;
            }
            setAdjustFeedback({
              type: 'success',
              message: `Metas y techo actualizados en Supabase para ${branchObj.nombre}.`,
            });
          } finally {
            setSavingAdjust(false);
          }
        };

        const handleApplyAccumulatedTarget = async (
          tipo: 'Refrendo' | 'Gasto'
        ) => {
          if (!onCreateGastoORefrendo) return;
          const rawInput =
            tipo === 'Refrendo' ? targetAccumRefrendos : targetAccumGastos;
          if (!rawInput.trim()) return;
          const currentSum =
            tipo === 'Refrendo'
              ? branchSummary?.montoRefrendos || 0
              : branchSummary?.gastoRealTotal || 0;
          const desired = parseMoneyInput(rawInput);
          const delta = roundMoney2(desired - currentSum);
          if (Math.abs(delta) < 0.01) {
            setAdjustFeedback({
              type: 'success',
              message: `El acumulado de ${tipo.toLowerCase()}s ya coincide con ${formatMXN(desired, 2)}.`,
            });
            return;
          }
          setSavingAdjust(true);
          setAdjustFeedback(null);
          try {
            const techoSuc = roundMoney2(
              metas.find((m) => m.sucursal_id === branchObj.id)
                ?.techo_gasto_mensual ?? branchObj.techo_gasto_mensual ?? 0
            );
            const metaRefSuc = roundMoney2(
              metas.find((m) => m.sucursal_id === branchObj.id)
                ?.meta_refrendos_mensual ?? branchObj.meta_refrendos_mensual ?? 0
            );
            const existingAdj = branchMovements.find(
              (r) =>
                r.tipo === tipo &&
                (r.categoria === 'Ajuste administrativo' ||
                  r.concepto.toLowerCase().includes('ajuste') ||
                  r.concepto.toLowerCase().includes('fijaci'))
            );
            if (existingAdj && onUpdateGastoORefrendo) {
              const updatedAdj: GastoYRefrendo = {
                ...existingAdj,
                sucursal_id: branchObj.id,
                sucursal_nombre: branchObj.nombre,
                sucursal: branchObj.nombre,
                monto_real: roundMoney2(
                  (Number(existingAdj.monto_real) || 0) + delta
                ),
                concepto: `Ajuste directo acumulado (${formatMXN(desired, 2)})`,
                presupuesto_limite: tipo === 'Gasto' ? techoSuc : 0,
                meta_refrendos: tipo === 'Refrendo' ? metaRefSuc : 0,
                fecha: defaultTargetFecha,
              };
              const updRes = await onUpdateGastoORefrendo(updatedAdj);
              if (!updRes.ok) {
                setAdjustFeedback({
                  type: 'error',
                  message:
                    updRes.error || 'No se pudo actualizar el ajuste acumulado.',
                });
                return;
              }
            } else {
              const adj: GastoYRefrendo = {
                id: `gr-${Date.now()}`,
                sucursal_id: branchObj.id,
                sucursal_nombre: branchObj.nombre,
                sucursal: branchObj.nombre,
                cajera_nombre: branchObj.responsable_caja || 'Administración',
                tipo,
                categoria: 'Ajuste administrativo',
                concepto: `Ajuste directo acumulado (${formatMXN(currentSum, 2)} → ${formatMXN(desired, 2)})`,
                monto_real: delta,
                presupuesto_limite: tipo === 'Gasto' ? techoSuc : 0,
                cantidad_refrendos: 0,
                meta_refrendos: tipo === 'Refrendo' ? metaRefSuc : 0,
                fecha: defaultTargetFecha,
                responsable: 'Creador / Administrador',
                evidencia_url: null,
                notas: 'Ajuste aplicado desde Panel de control',
              };
              const res = await onCreateGastoORefrendo(adj);
              if (!res.ok) {
                setAdjustFeedback({
                  type: 'error',
                  message:
                    res.error || 'No se pudo aplicar el ajuste acumulado.',
                });
                return;
              }
            }
            let gastoNote = '';
            if (tipo === 'Gasto' && techoSuc > 0) {
              const pctAfter = roundMoney2((desired / techoSuc) * 100);
              if (desired > techoSuc) {
                gastoNote = ` · ALERTA ROJA: Excedido por: +${formatMXN(desired - techoSuc, 2)} (${pctAfter.toFixed(1)}% del techo).`;
              } else if (pctAfter >= 85) {
                gastoNote = ` · ALERTA PREVENTIVA (${pctAfter.toFixed(1)}%): Disponible: ${formatMXN(techoSuc - desired, 2)}.`;
              } else {
                gastoNote = ` · Disponible: ${formatMXN(techoSuc - desired, 2)} (${pctAfter.toFixed(1)}% del techo).`;
              }
            }
            setAdjustFeedback({
              type: 'success',
              message: `Acumulado de ${tipo.toLowerCase()}s ajustado a ${formatMXN(desired, 2)} en Supabase.${gastoNote}`,
            });
          } finally {
            setSavingAdjust(false);
          }
        };

        const handleSaveMovementRecord = async (e: React.FormEvent) => {
          e.preventDefault();
          if (!adjustRecordForm.monto_real.trim()) return;
          setSavingAdjust(true);
          setAdjustFeedback(null);
          try {
            const existingRec = adjustRecordForm.editingId
              ? branchMovements.find((r) => r.id === adjustRecordForm.editingId)
              : undefined;
            const resolvedConcepto =
              adjustRecordForm.concepto.trim() ||
              (adjustRecordForm.tipo === 'Refrendo'
                ? 'Captura de refrendos ($)'
                : 'Registro de gasto');
            const payloadRec: GastoYRefrendo = {
              ...(existingRec || {
                id: `gr-${Date.now()}`,
                sucursal_id: branchObj.id,
                sucursal_nombre: branchObj.nombre,
                sucursal: branchObj.nombre,
                cajera_nombre: branchObj.responsable_caja || 'Administración',
                categoria: 'Operación de Sucursal',
                responsable: 'Creador / Administrador',
                evidencia_url: null,
              }),
              tipo: adjustRecordForm.tipo,
              concepto: resolvedConcepto,
              monto_real: parseMoneyInput(adjustRecordForm.monto_real),
              presupuesto_limite:
                adjustRecordForm.tipo === 'Gasto'
                  ? parseMoneyInput(adjustRecordForm.presupuesto_limite)
                  : 0,
              cantidad_refrendos:
                adjustRecordForm.tipo === 'Refrendo'
                  ? Number(adjustRecordForm.cantidad_refrendos) || 0
                  : 0,
              meta_refrendos:
                adjustRecordForm.tipo === 'Refrendo'
                  ? parseMoneyInput(adjustMetaForm.meta_refrendos_mensual)
                  : 0,
              fecha: adjustRecordForm.fecha || todayStr,
              notas: adjustRecordForm.notas.trim(),
            };

            const res =
              existingRec && onUpdateGastoORefrendo
                ? await onUpdateGastoORefrendo(payloadRec)
                : onCreateGastoORefrendo
                  ? await onCreateGastoORefrendo(payloadRec)
                  : { ok: false, error: 'Operación no disponible' };

            if (!res.ok) {
              setAdjustFeedback({
                type: 'error',
                message: res.error || 'No se pudo guardar el movimiento.',
              });
              return;
            }
            const savedType = adjustRecordForm.tipo;
            const savedFecha = adjustRecordForm.fecha || todayStr;
            const savedMonto = payloadRec.monto_real;
            const techoSuc = roundMoney2(
              metas.find((m) => m.sucursal_id === branchObj.id)
                ?.techo_gasto_mensual ?? branchObj.techo_gasto_mensual ?? 0
            );
            let ceilingMsg = '';
            if (savedType === 'Gasto' && techoSuc > 0) {
              const monthKey = savedFecha.slice(0, 7);
              const existingMonthGastos = gastosYRefrendos.filter(
                (r) =>
                  r.id !== payloadRec.id &&
                  r.tipo === 'Gasto' &&
                  matchesSucursalRecord(r, branchObj) &&
                  (r.fecha || '').startsWith(monthKey)
              );
              const newTotal = roundMoney2(
                existingMonthGastos.reduce(
                  (acc, r) => acc + (Number(r.monto_real) || 0),
                  0
                ) + savedMonto
              );
              const pct = roundMoney2((newTotal / techoSuc) * 100);
              if (newTotal > techoSuc) {
                ceilingMsg = ` · ALERTA ROJA: acumulado ${formatMXN(newTotal, 2)} · Excedido por: +${formatMXN(newTotal - techoSuc, 2)} (${pct.toFixed(1)}% del techo).`;
              } else if (pct >= 85) {
                ceilingMsg = ` · ALERTA PREVENTIVA (${pct.toFixed(1)}%): Disponible: ${formatMXN(techoSuc - newTotal, 2)}.`;
              } else {
                ceilingMsg = ` · Disponible: ${formatMXN(techoSuc - newTotal, 2)} (${pct.toFixed(1)}% del techo).`;
              }
            }
            setAdjustRecordForm({
              editingId: '',
              tipo: adjustRecordForm.tipo,
              concepto: '',
              monto_real: '',
              presupuesto_limite: adjustMetaForm.techo_gasto_mensual,
              cantidad_refrendos: '1',
              fecha: fechaHasta || todayStr,
              notas: '',
            });
            setAdjustFeedback({
              type: 'success',
              message: `${
                existingRec
                  ? 'Registro actualizado en Supabase.'
                  : 'Movimiento registrado en Supabase.'
              }${ceilingMsg}`,
            });
          } finally {
            setSavingAdjust(false);
          }
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F172B]/50 backdrop-blur-[2px]"
            onClick={() => setAdjustModalBranchId(null)}
          >
            <div
              className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-[#E6DDF5] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-[#F1ECF9]">
                <div>
                  <h3 className="font-display text-base font-bold text-[#1F172B]">
                    Ajuste directo · {branchObj.nombre}
                  </h3>
                  <p className="text-xs text-[#7A6B93]">
                    Modifica montos registrados, acumulados, metas o techos directamente en Supabase.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAdjustModalBranchId(null)}
                  className="p-1.5 rounded-lg text-[#6E5F87] hover:bg-[#F5F0FC]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-6 pt-3 border-b border-[#F1ECF9] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#F5F0FC] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setAdjustTab('montos')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      adjustTab === 'montos'
                        ? 'bg-white text-[#5B21B6] shadow-xs'
                        : 'text-[#6E5F87]'
                    }`}
                  >
                    Montos y Acumulados
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustTab('metas')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      adjustTab === 'metas'
                        ? 'bg-white text-[#5B21B6] shadow-xs'
                        : 'text-[#6E5F87]'
                    }`}
                  >
                    Metas y Techo de gasto
                  </button>
                </div>

                <select
                  value={branchObj.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const nextSum = activeSummaries.find(
                      (s) => s.sucursal.id === nextId
                    );
                    const nextSuc = sucursales.find((s) => s.id === nextId);
                    const nextM = metas.find((mt) => mt.sucursal_id === nextId);
                    setAdjustFeedback(null);
                    setAdjustModalBranchId(nextId);
                    const nextDailyDefault =
                      nextM?.meta_llamadas_diarias ??
                      nextSuc?.meta_llamadas_diarias ??
                      30;
                    setAdjustMetaForm({
                      meta_llamadas_diarias: String(nextDailyDefault),
                      meta_llamadas_mes: String(
                        nextM?.meta_llamadas_mes ??
                          nextSuc?.meta_llamadas_mes ??
                          nextDailyDefault * 30
                      ),
                      meta_actividades_diarias: String(
                        nextM?.meta_actividades_diarias ??
                          nextSuc?.meta_actividades_diarias ??
                          9
                      ),
                      meta_refrendos_mensual: String(
                        nextM?.meta_refrendos_mensual ??
                          nextSuc?.meta_refrendos_mensual ??
                          40
                      ),
                      techo_gasto_mensual: String(
                        nextM?.techo_gasto_mensual ??
                          nextSuc?.techo_gasto_mensual ??
                          0
                      ),
                    });
                    setTargetAccumRefrendos(
                      String(nextSum?.montoRefrendos ?? 0)
                    );
                    setTargetAccumGastos(String(nextSum?.gastoRealTotal ?? 0));
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-semibold text-[#5B21B6]"
                >
                  {sucursales
                    .filter((s) => s.activa)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nombre}
                      </option>
                    ))}
                </select>
              </div>

              <div className="p-6 overflow-y-auto space-y-5">
                {adjustFeedback && (
                  <div
                    role="alert"
                    className={`rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 border ${
                      adjustFeedback.type === 'error'
                        ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                        : 'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D]'
                    }`}
                  >
                    <span>{adjustFeedback.message}</span>
                    <button
                      type="button"
                      onClick={() => setAdjustFeedback(null)}
                      className="font-bold underline shrink-0"
                    >
                      Cerrar
                    </button>
                  </div>
                )}

                {adjustTab === 'metas' ? (
                  <form onSubmit={handleSaveBranchMetas} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#55476E] mb-1">
                          Meta refrendos del mes ($)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={adjustMetaForm.meta_refrendos_mensual}
                          onChange={(e) =>
                            setAdjustMetaForm({
                              ...adjustMetaForm,
                              meta_refrendos_mensual: e.target.value,
                            })
                          }
                          placeholder="Ej. $1,808,484.55"
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#55476E] mb-1">
                          Techo máximo de gasto ($)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={adjustMetaForm.techo_gasto_mensual}
                          onChange={(e) =>
                            setAdjustMetaForm({
                              ...adjustMetaForm,
                              techo_gasto_mensual: e.target.value,
                            })
                          }
                          placeholder="Ej. $294,878.63"
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#55476E] mb-1">
                          Meta llamadas/día
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={adjustMetaForm.meta_llamadas_diarias}
                          onChange={(e) =>
                            setAdjustMetaForm({
                              ...adjustMetaForm,
                              meta_llamadas_diarias: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#55476E] mb-1">
                          Meta llamadas/mes
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={adjustMetaForm.meta_llamadas_mes}
                          onChange={(e) =>
                            setAdjustMetaForm({
                              ...adjustMetaForm,
                              meta_llamadas_mes: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num font-semibold text-[#5B21B6]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#55476E] mb-1">
                          Meta actividades/día
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={adjustMetaForm.meta_actividades_diarias}
                          onChange={(e) =>
                            setAdjustMetaForm({
                              ...adjustMetaForm,
                              meta_actividades_diarias: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={savingAdjust}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingAdjust
                          ? 'Guardando...'
                          : 'Guardar metas y techo en Supabase'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-5">
                    {/* Direct Accumulated Value Adjustment */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-[#EAE3F5] bg-[#FAF8FC] p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#1F172B]">
                            Acumulado Refrendos
                          </span>
                          <span className="font-mono-num text-[#6D28D9] font-bold">
                            Actual:{' '}
                            {formatCurrencyClean(
                              branchSummary?.montoRefrendos ?? 0
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={targetAccumRefrendos}
                            onChange={(e) =>
                              setTargetAccumRefrendos(e.target.value)
                            }
                            placeholder="Ej. $1,808,484.55"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num"
                          />
                          <button
                            type="button"
                            disabled={savingAdjust}
                            onClick={() =>
                              void handleApplyAccumulatedTarget('Refrendo')
                            }
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-50"
                          >
                            Aplicar
                          </button>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#EAE3F5] bg-[#FAF8FC] p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#1F172B]">
                            Acumulado Gastos
                          </span>
                          <span className="font-mono-num text-[#BE185D] font-bold">
                            Actual:{' '}
                            {formatMXN(branchSummary?.gastoRealTotal ?? 0, 2)}
                          </span>
                        </div>
                        {(() => {
                          const techoBranch = branchSummary?.gastoPresupuestoTotal ?? 0;
                          const currGasto = branchSummary?.gastoRealTotal ?? 0;
                          const diffBranch = roundMoney2(techoBranch - currGasto);
                          if (techoBranch <= 0) return null;
                          return (
                            <p
                              className={`text-[11px] font-mono-num font-semibold ${
                                diffBranch < 0
                                  ? 'text-[#BE123C]'
                                  : (currGasto / techoBranch) * 100 >= 85
                                    ? 'text-[#B45309]'
                                    : 'text-[#15803D]'
                              }`}
                            >
                              Techo: {formatMXN(techoBranch, 2)} ·{' '}
                              {diffBranch < 0
                                ? `Excedido por: +${formatMXN(Math.abs(diffBranch), 2)}`
                                : `Disponible: ${formatMXN(diffBranch, 2)}`}
                            </p>
                          );
                        })()}
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={targetAccumGastos}
                            onChange={(e) =>
                              setTargetAccumGastos(e.target.value)
                            }
                            placeholder="Ej. $294,878.63"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num"
                          />
                          <button
                            type="button"
                            disabled={savingAdjust}
                            onClick={() =>
                              void handleApplyAccumulatedTarget('Gasto')
                            }
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#DB2777] hover:bg-[#BE185D] text-white disabled:opacity-50"
                          >
                            Aplicar
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Add or Edit Individual Movement */}
                    <form
                      onSubmit={handleSaveMovementRecord}
                      className="rounded-xl border border-[#EAE3F5] p-4 space-y-3 bg-white"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold text-[#1F172B]">
                          {adjustRecordForm.editingId
                            ? 'Editando movimiento seleccionado'
                            : 'Agregar movimiento o ajuste manual'}
                        </h4>
                        {adjustRecordForm.editingId && (
                          <button
                            type="button"
                            onClick={() =>
                              setAdjustRecordForm({
                                editingId: '',
                                tipo: 'Refrendo',
                                concepto: '',
                                monto_real: '',
                                presupuesto_limite:
                                  adjustMetaForm.techo_gasto_mensual,
                                cantidad_refrendos: '1',
                                fecha: fechaHasta || todayStr,
                                notas: '',
                              })
                            }
                            className="text-[11px] font-semibold text-[#6E5F87] hover:underline"
                          >
                            Cancelar edición
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <select
                          value={adjustRecordForm.tipo}
                          onChange={(e) =>
                            setAdjustRecordForm({
                              ...adjustRecordForm,
                              tipo: e.target.value as 'Refrendo' | 'Gasto',
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] text-xs font-semibold"
                        >
                          <option value="Refrendo">Refrendo</option>
                          <option value="Gasto">Gasto</option>
                        </select>
                        <input
                          type="date"
                          value={adjustRecordForm.fecha}
                          onChange={(e) =>
                            setAdjustRecordForm({
                              ...adjustRecordForm,
                              fecha: e.target.value,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] text-xs font-mono-num"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          required
                          placeholder="Monto ($ ej. 1,500.50)"
                          value={adjustRecordForm.monto_real}
                          onChange={(e) =>
                            setAdjustRecordForm({
                              ...adjustRecordForm,
                              monto_real: e.target.value,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] text-xs font-mono-num"
                        />
                        <input
                          type="text"
                          placeholder="Concepto (opcional)"
                          value={adjustRecordForm.concepto}
                          onChange={(e) =>
                            setAdjustRecordForm({
                              ...adjustRecordForm,
                              concepto: e.target.value,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] text-xs"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="submit"
                          disabled={savingAdjust}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-50"
                        >
                          {adjustRecordForm.editingId ? (
                            <Save className="h-3.5 w-3.5" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                          {adjustRecordForm.editingId
                            ? 'Actualizar registro'
                            : 'Guardar movimiento'}
                        </button>
                      </div>
                    </form>

                    {/* Existing Branch Movements List */}
                    <div className="border border-[#EAE3F5] rounded-xl overflow-hidden">
                      <div className="px-4 py-2.5 bg-[#FAF8FC] border-b border-[#F1ECF9] text-xs font-bold text-[#1F172B]">
                        Movimientos en el periodo ({branchMovements.length})
                      </div>
                      {branchMovements.length === 0 ? (
                        <p className="p-4 text-xs text-[#7A6B93] text-center">
                          Sin movimientos registrados en el rango actual.
                        </p>
                      ) : (
                        <div className="max-h-52 overflow-y-auto divide-y divide-[#F3EEF9]">
                          {branchMovements.map((mov) => (
                            <div
                              key={mov.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-[#FCFAFE]"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`font-semibold ${
                                      mov.tipo === 'Refrendo'
                                        ? 'text-[#BE185D]'
                                        : 'text-[#6D28D9]'
                                    }`}
                                  >
                                    {mov.tipo}
                                  </span>
                                  <span className="font-mono-num text-[#8B7CA5]">
                                    {mov.fecha}
                                  </span>
                                  <span className="font-medium text-[#1F172B] truncate">
                                    {mov.concepto}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono-num font-bold text-[#1F172B]">
                                  {formatCurrencyClean(mov.monto_real)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAdjustRecordForm({
                                      editingId: mov.id,
                                      tipo: mov.tipo,
                                      concepto: mov.concepto,
                                      monto_real: String(mov.monto_real),
                                      presupuesto_limite: String(
                                        mov.presupuesto_limite
                                      ),
                                      cantidad_refrendos: String(
                                        mov.cantidad_refrendos
                                      ),
                                      fecha: mov.fecha,
                                      notas: mov.notas || '',
                                    })
                                  }
                                  title="Editar este monto"
                                  className="p-1 rounded-lg text-[#5B21B6] hover:bg-[#F3ECFC]"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                {onDeleteGastoORefrendo && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onDeleteGastoORefrendo(mov)
                                    }
                                    title="Eliminar movimiento"
                                    className="p-1 rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Evidence Photo Lightbox */}
      {lightboxImg && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F172B]/70 backdrop-blur-[2px]"
          onClick={() => setLightboxImg(null)}
        >
          <div
            className="max-w-2xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-[#E6DDF5]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#F1ECF9]">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1F172B] truncate">
                  {lightboxImg.title}
                </p>
                <p className="text-xs text-[#7A6B93] truncate">
                  {lightboxImg.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxImg(null)}
                className="p-1.5 rounded-lg text-[#6E5F87] hover:bg-[#F5F0FC]"
                aria-label="Cerrar imagen"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 bg-[#FAF8FC] flex items-center justify-center max-h-[75vh]">
              <img
                src={lightboxImg.url}
                alt={lightboxImg.title}
                className="max-h-[68vh] w-auto rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
