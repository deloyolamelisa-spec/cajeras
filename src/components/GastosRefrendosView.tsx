import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Plus,
  TrendingUp,
  Upload,
  X,
  Trash2,
  Image as ImageIcon,
} from 'lucide-react';
import {
  BranchMetricSummary,
  GastoYRefrendo,
  MetaSucursal,
  RolUsuario,
  Sucursal,
} from '../types/controlops';
import {
  computeBranchSummaries,
  formatCurrencyClean,
  formatMXN,
  formatPercent,
  getTodayLocalYYYYMMDD,
  matchesSucursalRecord,
  parseMoneyInput,
  roundMoney2,
} from '../utils/calculations';
import { ServiceResult, uploadEvidenciaFoto } from '../services/controlOpsService';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';

interface GastosRefrendosViewProps {
  registros: GastoYRefrendo[];
  summaries: BranchMetricSummary[];
  sucursales: Sucursal[];
  metas?: MetaSucursal[];
  selectedSucursalId: string;
  userRole: RolUsuario;
  currentUserId?: string;
  currentUserName?: string;
  fixedTab?: 'gastos' | 'refrendos';
  onCreateRegistro: (nuevo: GastoYRefrendo) => Promise<ServiceResult | void>;
  onUpdateRegistro?: (updated: GastoYRefrendo) => Promise<ServiceResult | void>;
  onDeleteRegistro: (registro: GastoYRefrendo) => Promise<void>;
  onDeleteEvidenciaRegistro: (registro: GastoYRefrendo) => Promise<void>;
  openCreateModalExternal?: boolean;
  onCloseCreateModalExternal?: () => void;
}

export const GastosRefrendosView: React.FC<GastosRefrendosViewProps> = ({
  registros,
  summaries,
  sucursales,
  metas,
  selectedSucursalId,
  userRole,
  currentUserId,
  currentUserName,
  fixedTab,
  onCreateRegistro,
  onUpdateRegistro,
  onDeleteRegistro,
  onDeleteEvidenciaRegistro,
  openCreateModalExternal = false,
  onCloseCreateModalExternal,
}) => {
  const isCajera = userRole === 'cajera';
  const isCreador = userRole === 'creador';
  const canMutateModal = isCajera || isCreador;
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [budgetAlert, setBudgetAlert] = useState<{
    level: 'warning' | 'danger';
    sucursalNombre: string;
    acumulado: number;
    techo: number;
    pct: number;
    exceso: number;
  } | null>(null);
  const [subTab, setSubTab] = useState<'gastos' | 'refrendos' | 'bitacora'>(
    fixedTab ?? 'gastos'
  );
  const activeTab = fixedTab ?? subTab;
  const [showNewModal, setShowNewModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    mode: 'record' | 'photo';
    registro: GastoYRefrendo;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [todayStr, setTodayStr] = useState<string>(() =>
    getTodayLocalYYYYMMDD()
  );
  const [selectedRefrendoMonth, setSelectedRefrendoMonth] = useState<string>(
    () => getTodayLocalYYYYMMDD().slice(0, 7)
  );
  const [selectedGastoMonth, setSelectedGastoMonth] = useState<string>(() =>
    getTodayLocalYYYYMMDD().slice(0, 7)
  );
  const [quickRefrendoInputs, setQuickRefrendoInputs] = useState<
    Record<string, string>
  >({});
  const [quickSavingBranchId, setQuickSavingBranchId] = useState<string | null>(
    null
  );
  const [quickGastoInputs, setQuickGastoInputs] = useState<
    Record<string, string>
  >({});
  const [quickSavingGastoBranchId, setQuickSavingGastoBranchId] = useState<
    string | null
  >(null);
  const [amountModalMode, setAmountModalMode] = useState<'sumar' | 'fijar'>(
    'sumar'
  );

  useEffect(() => {
    const syncToday = () => {
      const latest = getTodayLocalYYYYMMDD();
      setTodayStr((prev) => (prev === latest ? prev : latest));
    };
    const interval = window.setInterval(syncToday, 30000);
    window.addEventListener('focus', syncToday);
    document.addEventListener('visibilitychange', syncToday);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncToday);
      document.removeEventListener('visibilitychange', syncToday);
    };
  }, []);

  const [editingRegistro, setEditingRegistro] =
    useState<GastoYRefrendo | null>(null);

  const defaultSucursal =
    selectedSucursalId === 'todas'
      ? sucursales[0]?.id || 'suc-centro'
      : selectedSucursalId;

  const [form, setForm] = useState({
    sucursal_id: defaultSucursal,
    tipo: (fixedTab === 'refrendos' ? 'Refrendo' : 'Gasto') as
      | 'Gasto'
      | 'Refrendo',
    categoria: 'Operación de Sucursal',
    concepto: '',
    monto_real: '1200',
    presupuesto_limite: '1500',
    cantidad_refrendos: '0',
    meta_refrendos: '45',
    fecha: todayStr,
    notas: '',
  });

  const getBranchTechoGasto = (sucId: string): number => {
    const m = metas?.find((mt) => mt.sucursal_id === sucId);
    const s = sucursales.find((suc) => suc.id === sucId);
    return roundMoney2(m?.techo_gasto_mensual ?? s?.techo_gasto_mensual ?? 0);
  };

  const openCreateModal = () => {
    setEditingRegistro(null);
    setSaveError(null);
    const preferredTipo: 'Gasto' | 'Refrendo' =
      fixedTab === 'refrendos' || activeTab === 'refrendos'
        ? 'Refrendo'
        : 'Gasto';
    const targetSucId =
      selectedSucursalId === 'todas'
        ? sucursales[0]?.id || 'suc-centro'
        : selectedSucursalId;
    const branchTecho = getBranchTechoGasto(targetSucId);
    const activeMonth =
      preferredTipo === 'Refrendo' ? selectedRefrendoMonth : selectedGastoMonth;
    setAmountModalMode('sumar');
    setForm((prev) => ({
      ...prev,
      sucursal_id: targetSucId,
      tipo: preferredTipo,
      concepto: '',
      monto_real: '',
      presupuesto_limite: String(branchTecho),
      cantidad_refrendos: '0',
      fecha:
        activeMonth && activeMonth !== todayStr.slice(0, 7)
          ? `${activeMonth}-01`
          : getTodayLocalYYYYMMDD(),
      notas: '',
    }));
    setReceiptFile(null);
    setShowNewModal(true);
  };

  const openEditModal = (registro: GastoYRefrendo) => {
    if (!isCreador) return;
    setEditingRegistro(registro);
    setSaveError(null);
    setForm({
      sucursal_id: registro.sucursal_id,
      tipo: registro.tipo,
      categoria: registro.categoria || 'Operación de Sucursal',
      concepto: registro.concepto,
      monto_real: String(registro.monto_real ?? 0),
      presupuesto_limite: String(registro.presupuesto_limite ?? 0),
      cantidad_refrendos: String(registro.cantidad_refrendos ?? 0),
      meta_refrendos: String(registro.meta_refrendos ?? 0),
      fecha: registro.fecha || getTodayLocalYYYYMMDD(),
      notas: registro.notas || '',
    });
    setReceiptFile(null);
    setShowNewModal(true);
  };

  const isModalOpen = canMutateModal && (showNewModal || openCreateModalExternal);
  const closeModal = () => {
    setShowNewModal(false);
    setEditingRegistro(null);
    onCloseCreateModalExternal?.();
  };

  const gastoSummaries = useMemo(() => {
    const monthPrefix = selectedGastoMonth || todayStr.slice(0, 7);
    const computed =
      sucursales.length > 0
        ? computeBranchSummaries(
            sucursales,
            [],
            [],
            registros,
            [],
            'lunes',
            metas || [],
            [],
            { monthPrefix }
          )
        : summaries;
    const filtered =
      selectedSucursalId === 'todas'
        ? computed
        : computed.filter((s) => s.sucursal.id === selectedSucursalId);
    return filtered.slice().sort((a, b) => {
      if (a.excedioPresupuesto !== b.excedioPresupuesto) {
        return a.excedioPresupuesto ? 1 : -1;
      }
      if (Math.abs(a.pctUsoPresupuesto - b.pctUsoPresupuesto) > 0.0001) {
        return a.pctUsoPresupuesto - b.pctUsoPresupuesto;
      }
      return a.gastoRealTotal - b.gastoRealTotal;
    });
  }, [
    selectedGastoMonth,
    todayStr,
    sucursales,
    registros,
    metas,
    summaries,
    selectedSucursalId,
  ]);

  const excedidas = useMemo(
    () => gastoSummaries.filter((s) => s.excedioPresupuesto),
    [gastoSummaries]
  );

  const enAlertaPreventiva = useMemo(
    () => gastoSummaries.filter((s) => s.alertaPreventivaPresupuesto),
    [gastoSummaries]
  );

  const scopedRegistros = useMemo(() => {
    if (selectedSucursalId === 'todas') return registros;
    const targetSuc = sucursales.find((s) => s.id === selectedSucursalId);
    if (targetSuc) {
      return registros.filter((r) => matchesSucursalRecord(r, targetSuc));
    }
    return registros.filter((r) => r.sucursal_id === selectedSucursalId);
  }, [registros, selectedSucursalId, sucursales]);

  const refrendoSummaries = useMemo(() => {
    const monthPrefix = selectedRefrendoMonth || todayStr.slice(0, 7);
    const computed =
      sucursales.length > 0
        ? computeBranchSummaries(
            sucursales,
            [],
            [],
            registros,
            [],
            'lunes',
            metas || [],
            [],
            { monthPrefix }
          )
        : summaries;
    const filtered =
      selectedSucursalId === 'todas'
        ? computed
        : computed.filter((s) => s.sucursal.id === selectedSucursalId);
    return filtered.slice().sort((a, b) => {
      if (Math.abs(b.pctRefrendos - a.pctRefrendos) > 0.0001) {
        return b.pctRefrendos - a.pctRefrendos;
      }
      return b.montoRefrendos - a.montoRefrendos;
    });
  }, [
    selectedRefrendoMonth,
    todayStr,
    sucursales,
    registros,
    metas,
    summaries,
    selectedSucursalId,
  ]);

  const periodRollup = useMemo(() => {
    const monthPrefix = todayStr.slice(0, 7);
    const gastoMonthPrefix = selectedGastoMonth || monthPrefix;
    const refMonthPrefix = selectedRefrendoMonth || monthPrefix;
    const gastosHoy = roundMoney2(
      scopedRegistros
        .filter((r) => r.tipo === 'Gasto' && r.fecha === todayStr)
        .reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    const gastosMes = roundMoney2(
      scopedRegistros
        .filter(
          (r) => r.tipo === 'Gasto' && r.fecha?.startsWith(gastoMonthPrefix)
        )
        .reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    const refrendosHoy = roundMoney2(
      scopedRegistros
        .filter((r) => r.tipo === 'Refrendo' && r.fecha === todayStr)
        .reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    const refrendosMes = roundMoney2(
      scopedRegistros
        .filter(
          (r) => r.tipo === 'Refrendo' && r.fecha?.startsWith(refMonthPrefix)
        )
        .reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    return {
      gastosHoy,
      gastosMes,
      refrendosHoy,
      refrendosMes,
      monthPrefix: gastoMonthPrefix,
      refMonthPrefix,
    };
  }, [
    scopedRegistros,
    todayStr,
    selectedGastoMonth,
    selectedRefrendoMonth,
  ]);

  const maxChartCeiling = useMemo(() => {
    const vals = gastoSummaries.flatMap((s) => [
      s.gastoRealTotal,
      s.gastoPresupuestoTotal,
    ]);
    return Math.max(1000, ...vals) * 1.15;
  }, [gastoSummaries]);

  const saveDirectRefrendoAmount = async (opts: {
    suc: Sucursal;
    rawAmountInput: string;
    mode: 'sumar' | 'fijar';
    fechaStr: string;
    conceptoOpt?: string;
    notasOpt?: string;
    cantidadOpt?: number;
    evidenciaUrl?: string | null;
  }): Promise<{ ok: boolean; message?: string; error?: string }> => {
    const cleaned = parseMoneyInput(opts.rawAmountInput);
    if (!opts.rawAmountInput.trim()) {
      return { ok: false, error: 'Ingresa un monto en pesos ($).' };
    }
    const monthPrefix = (opts.fechaStr || todayStr).slice(0, 7);
    const branchMonthRecords = registros.filter(
      (r) =>
        r.tipo === 'Refrendo' &&
        (r.fecha || '').startsWith(monthPrefix) &&
        matchesSucursalRecord(r, opts.suc)
    );
    const currentAccum = roundMoney2(
      branchMonthRecords.reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    const branchMeta = roundMoney2(
      metas?.find((m) => m.sucursal_id === opts.suc.id)
        ?.meta_refrendos_mensual ??
        opts.suc.meta_refrendos_mensual ??
        0
    );

    if (opts.mode === 'fijar') {
      const desired = roundMoney2(cleaned);
      const delta = roundMoney2(desired - currentAccum);
      if (Math.abs(delta) < 0.01) {
        return {
          ok: true,
          message: `${opts.suc.nombre}: el acumulado de ${monthPrefix} ya es ${formatMXN(desired, 2)}.`,
        };
      }
      const existingAdj = branchMonthRecords.find(
        (r) =>
          r.categoria === 'Ajuste administrativo' ||
          r.concepto.toLowerCase().includes('ajuste') ||
          r.concepto.toLowerCase().includes('fijaci')
      );
      if (existingAdj && onUpdateRegistro) {
        const updatedAdj: GastoYRefrendo = {
          ...existingAdj,
          sucursal_id: opts.suc.id,
          sucursal_nombre: opts.suc.nombre,
          sucursal: opts.suc.nombre,
          monto_real: roundMoney2((Number(existingAdj.monto_real) || 0) + delta),
          concepto:
            opts.conceptoOpt?.trim() ||
            `Acumulado ajustado (${formatMXN(desired, 2)})`,
          meta_refrendos: branchMeta,
          fecha: opts.fechaStr,
          notas: opts.notasOpt?.trim() ?? existingAdj.notas,
        };
        const updRes = await onUpdateRegistro(updatedAdj);
        if (updRes && updRes.ok === false) {
          return {
            ok: false,
            error:
              updRes.error ||
              'No se pudo actualizar el acumulado en Supabase.',
          };
        }
      } else {
        const nuevoAdj: GastoYRefrendo = {
          id: `gr-${Date.now()}`,
          sucursal_id: opts.suc.id,
          sucursal_nombre: opts.suc.nombre,
          sucursal: opts.suc.nombre,
          cajera_id: currentUserId || '',
          cajera_nombre: currentUserName || opts.suc.responsable_caja || '',
          tipo: 'Refrendo',
          categoria: 'Ajuste administrativo',
          concepto:
            opts.conceptoOpt?.trim() ||
            `Fijación de acumulado (${formatMXN(desired, 2)})`,
          monto_real: delta,
          presupuesto_limite: 0,
          cantidad_refrendos: opts.cantidadOpt ?? 0,
          meta_refrendos: branchMeta,
          fecha: opts.fechaStr,
          responsable: currentUserName || 'Creador / Administrador',
          evidencia_url: opts.evidenciaUrl ?? null,
          notas: opts.notasOpt?.trim() || 'Fijado desde Refrendos por Sucursal',
        };
        const createRes = await onCreateRegistro(nuevoAdj);
        if (createRes && createRes.ok === false) {
          return {
            ok: false,
            error:
              createRes.error ||
              'No se pudo guardar el acumulado en Supabase.',
          };
        }
      }
      return {
        ok: true,
        message: `${opts.suc.nombre}: acumulado de ${monthPrefix} fijado en ${formatMXN(desired, 2)} en Supabase.`,
      };
    }

    // mode === 'sumar'
    if (cleaned === 0) {
      return { ok: false, error: 'Ingresa un monto diferente de $0.00.' };
    }
    const nuevo: GastoYRefrendo = {
      id: `gr-${Date.now()}`,
      sucursal_id: opts.suc.id,
      sucursal_nombre: opts.suc.nombre,
      sucursal: opts.suc.nombre,
      cajera_id: currentUserId || '',
      cajera_nombre: currentUserName || opts.suc.responsable_caja || '',
      tipo: 'Refrendo',
      categoria: 'Operación de Sucursal',
      concepto: opts.conceptoOpt?.trim() || 'Captura de refrendos ($)',
      monto_real: cleaned,
      presupuesto_limite: 0,
      cantidad_refrendos: opts.cantidadOpt ?? 0,
      meta_refrendos: branchMeta,
      fecha: opts.fechaStr,
      responsable: currentUserName || opts.suc.responsable_caja || 'Administración',
      evidencia_url: opts.evidenciaUrl ?? null,
      notas: opts.notasOpt?.trim() || '',
    };
    const saveRes = await onCreateRegistro(nuevo);
    if (saveRes && saveRes.ok === false) {
      return {
        ok: false,
        error: saveRes.error || 'No se pudo guardar el monto en Supabase.',
      };
    }
    const nextTotal = roundMoney2(currentAccum + cleaned);
    return {
      ok: true,
      message: `${opts.suc.nombre}: se sumó ${formatMXN(cleaned, 2)} (nuevo acumulado: ${formatMXN(nextTotal, 2)}).`,
    };
  };

  const applyGastoTrafficAlert = (
    sucNombre: string,
    acumulado: number,
    techo: number
  ) => {
    if (techo <= 0) {
      setBudgetAlert(null);
      return;
    }
    const pct = roundMoney2((acumulado / techo) * 100);
    if (acumulado > techo) {
      setBudgetAlert({
        level: 'danger',
        sucursalNombre: sucNombre,
        acumulado,
        techo,
        pct,
        exceso: roundMoney2(acumulado - techo),
      });
    } else if (pct >= 85) {
      setBudgetAlert({
        level: 'warning',
        sucursalNombre: sucNombre,
        acumulado,
        techo,
        pct,
        exceso: 0,
      });
    } else {
      setBudgetAlert(null);
    }
  };

  const saveDirectGastoAmount = async (opts: {
    suc: Sucursal;
    rawAmountInput: string;
    mode: 'sumar' | 'fijar';
    fechaStr: string;
    conceptoOpt?: string;
    notasOpt?: string;
    evidenciaUrl?: string | null;
  }): Promise<{ ok: boolean; message?: string; error?: string }> => {
    const cleaned = parseMoneyInput(opts.rawAmountInput);
    if (!opts.rawAmountInput.trim()) {
      return { ok: false, error: 'Ingresa un monto en pesos ($).' };
    }
    const monthPrefix = (opts.fechaStr || todayStr).slice(0, 7);
    const branchMonthRecords = registros.filter(
      (r) =>
        r.tipo === 'Gasto' &&
        (r.fecha || '').startsWith(monthPrefix) &&
        matchesSucursalRecord(r, opts.suc)
    );
    const currentAccum = roundMoney2(
      branchMonthRecords.reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
    );
    const branchTecho = getBranchTechoGasto(opts.suc.id);

    if (opts.mode === 'fijar') {
      const desired = roundMoney2(cleaned);
      const delta = roundMoney2(desired - currentAccum);
      if (Math.abs(delta) < 0.01) {
        applyGastoTrafficAlert(opts.suc.nombre, desired, branchTecho);
        return {
          ok: true,
          message: `${opts.suc.nombre}: el gasto acumulado de ${monthPrefix} ya es ${formatMXN(desired, 2)}.`,
        };
      }
      const existingAdj = branchMonthRecords.find(
        (r) =>
          r.categoria === 'Ajuste administrativo' ||
          r.concepto.toLowerCase().includes('ajuste') ||
          r.concepto.toLowerCase().includes('fijaci')
      );
      if (existingAdj && onUpdateRegistro) {
        const updatedAdj: GastoYRefrendo = {
          ...existingAdj,
          sucursal_id: opts.suc.id,
          sucursal_nombre: opts.suc.nombre,
          sucursal: opts.suc.nombre,
          monto_real: roundMoney2((Number(existingAdj.monto_real) || 0) + delta),
          concepto:
            opts.conceptoOpt?.trim() ||
            `Gasto acumulado ajustado (${formatMXN(desired, 2)})`,
          presupuesto_limite: branchTecho,
          fecha: opts.fechaStr,
          notas: opts.notasOpt?.trim() ?? existingAdj.notas,
        };
        const updRes = await onUpdateRegistro(updatedAdj);
        if (updRes && updRes.ok === false) {
          return {
            ok: false,
            error:
              updRes.error ||
              'No se pudo actualizar el acumulado de gastos en Supabase.',
          };
        }
      } else {
        const nuevoAdj: GastoYRefrendo = {
          id: `gr-${Date.now()}`,
          sucursal_id: opts.suc.id,
          sucursal_nombre: opts.suc.nombre,
          sucursal: opts.suc.nombre,
          cajera_id: currentUserId || '',
          cajera_nombre: currentUserName || opts.suc.responsable_caja || '',
          tipo: 'Gasto',
          categoria: 'Ajuste administrativo',
          concepto:
            opts.conceptoOpt?.trim() ||
            `Fijación de gasto acumulado (${formatMXN(desired, 2)})`,
          monto_real: delta,
          presupuesto_limite: branchTecho,
          cantidad_refrendos: 0,
          meta_refrendos: 0,
          fecha: opts.fechaStr,
          responsable: currentUserName || 'Creador / Administrador',
          evidencia_url: opts.evidenciaUrl ?? null,
          notas: opts.notasOpt?.trim() || 'Fijado desde Control de Gastos',
        };
        const createRes = await onCreateRegistro(nuevoAdj);
        if (createRes && createRes.ok === false) {
          return {
            ok: false,
            error:
              createRes.error ||
              'No se pudo guardar el acumulado de gastos en Supabase.',
          };
        }
      }
      applyGastoTrafficAlert(opts.suc.nombre, desired, branchTecho);
      const diffMsg =
        branchTecho > 0
          ? desired > branchTecho
            ? ` · Excedido por: +${formatMXN(desired - branchTecho, 2)}`
            : ` · Disponible: ${formatMXN(branchTecho - desired, 2)}`
          : '';
      return {
        ok: true,
        message: `${opts.suc.nombre}: gasto acumulado de ${monthPrefix} fijado en ${formatMXN(desired, 2)} en Supabase${diffMsg}.`,
      };
    }

    // mode === 'sumar'
    if (cleaned === 0) {
      return { ok: false, error: 'Ingresa un monto diferente de $0.00.' };
    }
    const nuevo: GastoYRefrendo = {
      id: `gr-${Date.now()}`,
      sucursal_id: opts.suc.id,
      sucursal_nombre: opts.suc.nombre,
      sucursal: opts.suc.nombre,
      cajera_id: currentUserId || '',
      cajera_nombre: currentUserName || opts.suc.responsable_caja || '',
      tipo: 'Gasto',
      categoria: 'Operación de Sucursal',
      concepto: opts.conceptoOpt?.trim() || 'Registro de gasto ($)',
      monto_real: cleaned,
      presupuesto_limite: branchTecho,
      cantidad_refrendos: 0,
      meta_refrendos: 0,
      fecha: opts.fechaStr,
      responsable:
        currentUserName || opts.suc.responsable_caja || 'Administración',
      evidencia_url: opts.evidenciaUrl ?? null,
      notas: opts.notasOpt?.trim() || '',
    };
    const saveRes = await onCreateRegistro(nuevo);
    if (saveRes && saveRes.ok === false) {
      return {
        ok: false,
        error: saveRes.error || 'No se pudo guardar el gasto en Supabase.',
      };
    }
    const nextTotal = roundMoney2(currentAccum + cleaned);
    applyGastoTrafficAlert(opts.suc.nombre, nextTotal, branchTecho);
    const diffMsg =
      branchTecho > 0
        ? nextTotal > branchTecho
          ? ` · Excedido por: +${formatMXN(nextTotal - branchTecho, 2)}`
          : ` · Disponible: ${formatMXN(branchTecho - nextTotal, 2)}`
        : '';
    return {
      ok: true,
      message: `${opts.suc.nombre}: se sumó ${formatMXN(cleaned, 2)} (nuevo acumulado: ${formatMXN(nextTotal, 2)}${diffMsg}).`,
    };
  };

  const handleQuickGastoAction = async (
    suc: Sucursal,
    mode: 'sumar' | 'fijar'
  ) => {
    const rawVal = quickGastoInputs[suc.id] || '';
    setQuickSavingGastoBranchId(suc.id);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const targetFecha =
        selectedGastoMonth === todayStr.slice(0, 7)
          ? todayStr
          : `${selectedGastoMonth}-01`;
      const res = await saveDirectGastoAmount({
        suc,
        rawAmountInput: rawVal,
        mode,
        fechaStr: targetFecha,
      });
      if (!res.ok) {
        setSaveError(res.error || 'Error al guardar gasto.');
        return;
      }
      setQuickGastoInputs((prev) => ({ ...prev, [suc.id]: '' }));
      setSaveSuccess(res.message || 'Gasto guardado en Supabase.');
    } finally {
      setQuickSavingGastoBranchId(null);
    }
  };

  const handleQuickRefrendoAction = async (
    suc: Sucursal,
    mode: 'sumar' | 'fijar'
  ) => {
    const rawVal = quickRefrendoInputs[suc.id] || '';
    setQuickSavingBranchId(suc.id);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const targetFecha =
        selectedRefrendoMonth === todayStr.slice(0, 7)
          ? todayStr
          : `${selectedRefrendoMonth}-01`;
      const res = await saveDirectRefrendoAmount({
        suc,
        rawAmountInput: rawVal,
        mode,
        fechaStr: targetFecha,
      });
      if (!res.ok) {
        setSaveError(res.error || 'Error al guardar refrendo.');
        return;
      }
      setQuickRefrendoInputs((prev) => ({ ...prev, [suc.id]: '' }));
      setSaveSuccess(res.message || 'Monto guardado en Supabase.');
    } finally {
      setQuickSavingBranchId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedMonto = parseMoneyInput(form.monto_real);
    if (!form.monto_real.trim()) {
      setSaveError('Ingresa un monto en pesos ($).');
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const targetSucId =
        userRole === 'cajera' ? selectedSucursalId : form.sucursal_id;
      const suc =
        sucursales.find((s) => s.id === targetSucId) || sucursales[0];
      const safeSucursalNombre = (suc?.nombre || 'Sucursal').trim() || 'Sucursal';
      let evidenciaUrl: string | null = editingRegistro?.evidencia_url ?? null;
      if (receiptFile) {
        const res = await uploadEvidenciaFoto(
          receiptFile,
          'gastos',
          suc?.id || targetSucId
        );
        if (!res.uploadedToSupabase || !res.url) {
          setSaveError(
            res.error ||
              'No se pudo subir la foto del comprobante a Supabase Storage.'
          );
          return;
        }
        evidenciaUrl = res.url;
      }

      const safeFecha = isCreador
        ? form.fecha || getTodayLocalYYYYMMDD()
        : getTodayLocalYYYYMMDD();

      const evaluateBudgetCeilingAfterSave = (savedRecord: GastoYRefrendo) => {
        if (savedRecord.tipo !== 'Gasto') {
          setBudgetAlert(null);
          return;
        }
        const monthPrefix = (savedRecord.fecha || todayStr).slice(0, 7);
        const branchMeta = metas?.find(
          (m) => m.sucursal_id === (suc?.id || targetSucId)
        );
        const techo = roundMoney2(
          branchMeta?.techo_gasto_mensual ?? suc?.techo_gasto_mensual ?? 0
        );
        if (techo <= 0) {
          setBudgetAlert(null);
          return;
        }
        const otherMonthlyExpenses = registros.filter(
          (r) =>
            r.id !== savedRecord.id &&
            r.tipo === 'Gasto' &&
            (r.fecha || '').startsWith(monthPrefix) &&
            (suc
              ? matchesSucursalRecord(r, suc)
              : r.sucursal_id === savedRecord.sucursal_id)
        );
        const acumulado = roundMoney2(
          otherMonthlyExpenses.reduce(
            (acc, r) => acc + (Number(r.monto_real) || 0),
            0
          ) + (Number(savedRecord.monto_real) || 0)
        );
        const pct = roundMoney2((acumulado / techo) * 100);
        if (acumulado > techo) {
          setBudgetAlert({
            level: 'danger',
            sucursalNombre: safeSucursalNombre,
            acumulado,
            techo,
            pct,
            exceso: roundMoney2(acumulado - techo),
          });
        } else if (pct >= 85) {
          setBudgetAlert({
            level: 'warning',
            sucursalNombre: safeSucursalNombre,
            acumulado,
            techo,
            pct,
            exceso: 0,
          });
        } else {
          setBudgetAlert(null);
        }
      };

      const resolvedConcepto =
        form.concepto.trim() ||
        (form.tipo === 'Refrendo'
          ? 'Captura de refrendos ($)'
          : 'Registro de gasto');

      if (editingRegistro && onUpdateRegistro) {
        const updated: GastoYRefrendo = {
          ...editingRegistro,
          sucursal_id: suc?.id || targetSucId,
          sucursal_nombre: safeSucursalNombre,
          sucursal: safeSucursalNombre,
          tipo: form.tipo,
          categoria: form.categoria,
          concepto: resolvedConcepto,
          monto_real: cleanedMonto,
          presupuesto_limite:
            form.tipo === 'Gasto' ? parseMoneyInput(form.presupuesto_limite) : 0,
          cantidad_refrendos:
            form.tipo === 'Refrendo' ? Number(form.cantidad_refrendos) || 0 : 0,
          meta_refrendos:
            form.tipo === 'Refrendo' ? parseMoneyInput(form.meta_refrendos) : 0,
          fecha: safeFecha,
          evidencia_url: evidenciaUrl,
          notas: form.notas.trim(),
        };
        const updRes = await onUpdateRegistro(updated);
        if (updRes && updRes.ok === false) {
          setSaveError(
            updRes.error || 'No se pudo actualizar el registro en Supabase.'
          );
          return;
        }
        evaluateBudgetCeilingAfterSave(updated);
        setSaveSuccess(
          `Registro actualizado en Supabase (${formatMXN(updated.monto_real, 2)}).`
        );
        setReceiptFile(null);
        closeModal();
        return;
      }

      if (
        form.tipo === 'Gasto' &&
        isCreador &&
        suc &&
        amountModalMode === 'fijar'
      ) {
        const fixGastoRes = await saveDirectGastoAmount({
          suc,
          rawAmountInput: form.monto_real,
          mode: 'fijar',
          fechaStr: safeFecha,
          conceptoOpt: form.concepto.trim(),
          notasOpt: form.notas.trim(),
          evidenciaUrl,
        });
        if (!fixGastoRes.ok) {
          setSaveError(
            fixGastoRes.error ||
              'No se pudo fijar el acumulado de gastos en Supabase.'
          );
          return;
        }
        setSaveSuccess(
          fixGastoRes.message || 'Acumulado de gastos guardado en Supabase.'
        );
        setForm({
          ...form,
          concepto: '',
          monto_real: '',
          notas: '',
        });
        setReceiptFile(null);
        closeModal();
        return;
      }

      if (
        form.tipo === 'Refrendo' &&
        isCreador &&
        suc &&
        amountModalMode === 'fijar'
      ) {
        const fixRes = await saveDirectRefrendoAmount({
          suc,
          rawAmountInput: form.monto_real,
          mode: 'fijar',
          fechaStr: safeFecha,
          conceptoOpt: form.concepto.trim(),
          notasOpt: form.notas.trim(),
          cantidadOpt: Number(form.cantidad_refrendos) || 0,
          evidenciaUrl,
        });
        if (!fixRes.ok) {
          setSaveError(
            fixRes.error || 'No se pudo fijar el acumulado en Supabase.'
          );
          return;
        }
        setSaveSuccess(fixRes.message || 'Acumulado guardado en Supabase.');
        setForm({
          ...form,
          concepto: '',
          monto_real: '',
          notas: '',
        });
        setReceiptFile(null);
        closeModal();
        return;
      }

      const nuevo: GastoYRefrendo = {
        id: `gr-${Date.now()}`,
        sucursal_id: suc?.id || targetSucId,
        sucursal_nombre: safeSucursalNombre,
        sucursal: safeSucursalNombre,
        cajera_id: currentUserId || '',
        cajera_nombre: currentUserName || suc?.responsable_caja || '',
        tipo: form.tipo,
        categoria: form.categoria,
        concepto: resolvedConcepto,
        monto_real: cleanedMonto,
        presupuesto_limite:
          form.tipo === 'Gasto' ? parseMoneyInput(form.presupuesto_limite) : 0,
        cantidad_refrendos:
          form.tipo === 'Refrendo' ? Number(form.cantidad_refrendos) || 0 : 0,
        meta_refrendos:
          form.tipo === 'Refrendo' ? parseMoneyInput(form.meta_refrendos) : 0,
        fecha: safeFecha,
        responsable:
          (isCajera && currentUserName) ||
          currentUserName ||
          suc?.responsable_caja ||
          '',
        evidencia_url: evidenciaUrl,
        notas: form.notas.trim(),
      };
      const saveRes = await onCreateRegistro(nuevo);
      if (saveRes && saveRes.ok === false) {
        setSaveError(
          saveRes.error || 'No se pudo guardar el registro en Supabase.'
        );
        return;
      }
      evaluateBudgetCeilingAfterSave(nuevo);
      setSaveSuccess(
        `${nuevo.tipo} guardado en Supabase (${safeSucursalNombre}: ${formatMXN(nuevo.monto_real, 2)}).`
      );
      setForm({
        ...form,
        concepto: '',
        monto_real: '',
        notas: '',
      });
      setReceiptFile(null);
      closeModal();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {saveError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] px-4 py-3 text-xs sm:text-sm font-medium text-[#BE123C] flex items-center justify-between gap-3"
        >
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError(null)}
            className="font-bold underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {saveSuccess && (
        <div
          role="status"
          className="rounded-2xl bg-[#ECFDF5] border border-[#BBF7D0] px-4 py-3 text-xs sm:text-sm font-medium text-[#15803D] flex items-center justify-between gap-3"
        >
          <span>{saveSuccess}</span>
          <button
            type="button"
            onClick={() => setSaveSuccess(null)}
            className="font-bold underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {budgetAlert && (
        <div
          role="alert"
          className={`rounded-2xl px-4 py-3.5 text-xs sm:text-sm flex items-start justify-between gap-3 border ${
            budgetAlert.level === 'danger'
              ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
              : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 mt-0.5 ${
                budgetAlert.level === 'danger'
                  ? 'text-[#E11D48]'
                  : 'text-[#D97706]'
              }`}
            />
            <div>
              <p className="font-bold">
                {budgetAlert.level === 'danger'
                  ? `Sobrepaso de techo de gasto en ${budgetAlert.sucursalNombre} (${budgetAlert.pct.toFixed(1)}%)`
                  : `Alerta preventiva: ${budgetAlert.sucursalNombre} alcanzó el ${budgetAlert.pct.toFixed(1)}% de su techo de gasto`}
              </p>
              <p className="text-xs mt-0.5 font-mono-num">
                Acumulado del mes: {formatCurrencyClean(budgetAlert.acumulado)} /
                Techo autorizado: {formatCurrencyClean(budgetAlert.techo)}
                {budgetAlert.level === 'danger'
                  ? ` · Excedido por ${formatCurrencyClean(budgetAlert.exceso)}`
                  : ` · Disponible: ${formatCurrencyClean(Math.max(0, budgetAlert.techo - budgetAlert.acumulado))}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBudgetAlert(null)}
            className="font-bold underline shrink-0 text-xs"
          >
            Cerrar
          </button>
        </div>
      )}
      {/* Header & Sub-Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {!fixedTab ? (
          <div className="flex items-center gap-1 p-1 bg-white border border-[#EAE3F5] rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setSubTab('gastos')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'gastos'
                  ? 'bg-[#F3ECFC] text-[#5B21B6]'
                  : 'text-[#6E5F87] hover:text-[#1F172B]'
              }`}
            >
              Control de Gastos (Techo Máximo)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('refrendos')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'refrendos'
                  ? 'bg-[#F3ECFC] text-[#5B21B6]'
                  : 'text-[#6E5F87] hover:text-[#1F172B]'
              }`}
            >
              Refrendos por Sucursal
            </button>
            <button
              type="button"
              onClick={() => setSubTab('bitacora')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'bitacora'
                  ? 'bg-[#F3ECFC] text-[#5B21B6]'
                  : 'text-[#6E5F87] hover:text-[#1F172B]'
              }`}
            >
              Bitácora ({scopedRegistros.length})
            </button>
          </div>
        ) : (
          <div>
            <h2 className="font-display text-lg font-bold text-[#1F172B]">
              {fixedTab === 'refrendos'
                ? 'Mis Refrendos'
                : 'Mis Gastos y Techo Máximo'}
            </h2>
            <p className="text-xs text-[#7A6B93]">
              {fixedTab === 'refrendos'
                ? 'Avance mensual de renovaciones y captura diaria de refrendos'
                : 'Control operativo de gastos dentro del techo autorizado'}
            </p>
          </div>
        )}

        {canMutateModal ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            {isCreador
              ? 'Agregar / Ajustar monto'
              : fixedTab === 'refrendos'
                ? 'Registrar refrendo'
                : fixedTab === 'gastos'
                  ? 'Registrar gasto'
                  : 'Registrar gasto o refrendo'}
          </button>
        ) : (
          <span className="px-3 py-1.5 rounded-xl text-xs font-medium bg-[#FAF7FE] text-[#6D28D9] border border-[#EAE3F5] w-fit">
            Modo Auditoría
          </span>
        )}
      </div>

      {activeTab === 'gastos' && (
        <div className="space-y-6">
          {/* Alert Banners for Over-Budget (>100%) and Preventive (>=85%) Branches */}
          {excedidas.length > 0 && (
            <section className="rounded-2xl bg-[#FFF1F2] border border-[#FECDD3] p-5 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[#BE123C] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-sm font-bold text-[#881337]">
                    Alerta roja de sobrecosto: {excedidas.length} sucursal(es)
                    superaron su techo máximo autorizado (&gt;100%)
                  </h3>
                  <p className="text-xs text-[#9F1239] mt-0.5">
                    El presupuesto funciona como límite superior estricto.
                    Cualquier gasto por encima representa un exceso financiero.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {excedidas.map((s) => (
                  <div
                    key={s.sucursal.id}
                    className="rounded-xl bg-white border border-[#FECDD3] px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#1F172B]">
                        {s.sucursal.nombre}
                      </p>
                      <p className="text-xs text-[#6E5F87] font-mono-num">
                        Acumulado: {formatMXN(s.gastoRealTotal, 2)} vs Techo:{' '}
                        {formatMXN(s.gastoPresupuestoTotal, 2)}
                      </p>
                    </div>
                    <div className="text-right font-mono-num">
                      <p className="text-sm font-bold text-[#BE123C]">
                        Excedido por: +{formatMXN(s.excesoDinero, 2)}
                      </p>
                      <p className="text-xs font-semibold text-[#E11D48]">
                        {formatPercent(s.pctUsoPresupuesto, 1)} del techo
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {enAlertaPreventiva.length > 0 && (
            <section className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A] p-5 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-sm font-bold text-[#92400E]">
                    Alerta preventiva (≥85%): {enAlertaPreventiva.length}{' '}
                    sucursal(es) próximas a su techo máximo de gasto
                  </h3>
                  <p className="text-xs text-[#B45309] mt-0.5">
                    Controla los egresos restantes del mes para evitar superar el presupuesto autorizado en metas_sucursal.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {enAlertaPreventiva.map((s) => (
                  <div
                    key={s.sucursal.id}
                    className="rounded-xl bg-white border border-[#FCD34D] px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#1F172B]">
                        {s.sucursal.nombre}
                      </p>
                      <p className="text-xs text-[#6E5F87] font-mono-num">
                        Acumulado: {formatMXN(s.gastoRealTotal, 2)} vs Techo:{' '}
                        {formatMXN(s.gastoPresupuestoTotal, 2)}
                      </p>
                    </div>
                    <div className="text-right font-mono-num">
                      <p className="text-sm font-bold text-[#B45309]">
                        {formatPercent(s.pctUsoPresupuesto, 1)} del techo
                      </p>
                      <p className="text-xs font-semibold text-[#92400E]">
                        Disponible:{' '}
                        {formatMXN(
                          Math.max(0, s.gastoPresupuestoTotal - s.gastoRealTotal),
                          2
                        )}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {excedidas.length === 0 && enAlertaPreventiva.length === 0 && (
            <section className="rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] p-4 flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-[#15803D] shrink-0" />
              <p className="text-xs font-medium text-[#166534]">
                Todas las sucursales visibles operan debajo del 85% de su techo máximo
                de gasto autorizado.
              </p>
            </section>
          )}

          {/* Per-Branch Direct Gasto Capture & Traffic-Light Cards */}
          <section className="bg-white rounded-2xl border border-[#EAE3F5] p-5 md:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#1F172B]">
                  Control de Gastos por Sucursal (Techo Máximo)
                </h2>
                <p className="text-xs text-[#7A6B93] mt-0.5">
                  Hoy ({todayStr}):{' '}
                  <span className="font-mono-num font-bold text-[#1F172B]">
                    {formatMXN(periodRollup.gastosHoy, 2)}
                  </span>{' '}
                  · Acumulado del mes ({periodRollup.monthPrefix}):{' '}
                  <span className="font-mono-num font-bold text-[#5B21B6]">
                    {formatMXN(periodRollup.gastosMes, 2)}
                  </span>
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E] self-start sm:self-auto">
                <span>Mes:</span>
                <input
                  type="month"
                  aria-label="Mes de gastos"
                  value={selectedGastoMonth}
                  onChange={(e) =>
                    setSelectedGastoMonth(
                      e.target.value || todayStr.slice(0, 7)
                    )
                  }
                  className="px-2.5 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-mono-num font-semibold text-[#5B21B6] focus:outline-none focus:border-[#7C3AED]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {gastoSummaries.map((s) => {
                const margen = roundMoney2(
                  s.gastoPresupuestoTotal - s.gastoRealTotal
                );
                const quickInput = quickGastoInputs[s.sucursal.id] ?? '';
                const parsedQuick = parseMoneyInput(quickInput);
                const isQuickBusy = quickSavingGastoBranchId === s.sucursal.id;

                return (
                  <div
                    key={s.sucursal.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      s.excedioPresupuesto
                        ? 'border-[#FECDD3] bg-[#FFF1F2]/40'
                        : s.alertaPreventivaPresupuesto
                          ? 'border-[#FDE68A] bg-[#FFFBEB]/50'
                          : 'border-[#EAE3F5] bg-[#FCFAFE]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#1F172B] truncate">
                          {s.sucursal.nombre}
                        </h3>
                        <p className="text-xs text-[#7A6B93] truncate">
                          Responsable: {s.sucursal.responsable_caja}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono-num shrink-0 ${
                          s.excedioPresupuesto
                            ? 'bg-[#FFF1F2] text-[#BE123C]'
                            : s.alertaPreventivaPresupuesto
                              ? 'bg-[#FFFBEB] text-[#B45309]'
                              : 'bg-[#ECFDF5] text-[#15803D]'
                        }`}
                      >
                        {formatPercent(s.pctUsoPresupuesto, 1)} del techo
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-0.5">
                      <div>
                        <p className="text-[11px] font-medium text-[#7A6B93]">
                          Gasto acumulado ({periodRollup.monthPrefix})
                        </p>
                        <p className="text-base sm:text-lg font-bold font-mono-num text-[#1F172B]">
                          {formatMXN(s.gastoRealTotal, 2)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-medium text-[#7A6B93]">
                          Techo máximo ($)
                        </p>
                        <p className="text-sm sm:text-base font-semibold font-mono-num text-[#55476E]">
                          {formatMXN(s.gastoPresupuestoTotal, 2)}
                        </p>
                      </div>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-[#EFE9F8] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          s.excedioPresupuesto
                            ? 'bg-[#E11D48]'
                            : s.alertaPreventivaPresupuesto
                              ? 'bg-[#D97706]'
                              : 'bg-[#16A34A]'
                        }`}
                        style={{
                          width: `${
                            s.pctUsoPresupuesto <= 0
                              ? 0
                              : Math.min(100, Math.max(3, s.pctUsoPresupuesto))
                          }%`,
                        }}
                      />
                    </div>

                    <div
                      className={`rounded-lg px-3 py-2 text-xs font-bold font-mono-num flex items-center justify-between border ${
                        s.gastoPresupuestoTotal <= 0 && s.gastoRealTotal === 0
                          ? 'bg-[#FAF8FC] border-[#EAE3F5] text-[#6E5F87]'
                          : s.excedioPresupuesto
                            ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                            : s.alertaPreventivaPresupuesto
                              ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                              : 'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D]'
                      }`}
                    >
                      <span>
                        {s.excedioPresupuesto
                          ? `Excedido por: +${formatMXN(s.excesoDinero, 2)}`
                          : `Disponible: ${formatMXN(margen, 2)}`}
                      </span>
                      <span className="text-[11px] font-semibold">
                        {s.excedioPresupuesto
                          ? 'Techo excedido'
                          : s.alertaPreventivaPresupuesto
                            ? 'Alerta preventiva ≥85%'
                            : 'Dentro del techo'}
                      </span>
                    </div>

                    {isCreador && (
                      <div className="pt-1 border-t border-[#EFE9F8] space-y-1.5">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Monto de gastos para ${s.sucursal.nombre}`}
                            value={quickInput}
                            onChange={(e) =>
                              setQuickGastoInputs((prev) => ({
                                ...prev,
                                [s.sucursal.id]: e.target.value,
                              }))
                            }
                            placeholder="Ej. $294,878.63"
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                          />
                          <button
                            type="button"
                            disabled={isQuickBusy || !quickInput.trim()}
                            onClick={() =>
                              void handleQuickGastoAction(s.sucursal, 'sumar')
                            }
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#F3ECFC] hover:bg-[#E7DAFA] text-[#5B21B6] disabled:opacity-45 whitespace-nowrap"
                          >
                            + Sumar
                          </button>
                          <button
                            type="button"
                            disabled={isQuickBusy || !quickInput.trim()}
                            onClick={() =>
                              void handleQuickGastoAction(s.sucursal, 'fijar')
                            }
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-45 whitespace-nowrap"
                          >
                            {isQuickBusy ? 'Guardando...' : 'Fijar total'}
                          </button>
                        </div>
                        {quickInput.trim() && (
                          <p className="text-[10px] font-mono-num text-[#6E5F87]">
                            Monto limpio:{' '}
                            <strong className="text-[#5B21B6]">
                              {formatMXN(parsedQuick, 2)}
                            </strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Visual Chart: Techo Máximo vs Gasto Real */}
          <section className="bg-white rounded-2xl border border-[#EAE3F5] p-5 md:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#1F172B]">
                  Gráfica comparativa: Gasto Real vs Techo Máximo
                </h2>
                <p className="text-xs text-[#7A6B93]">
                  Hoy ({todayStr}):{' '}
                  <span className="font-mono-num font-bold text-[#1F172B]">
                    {formatMXN(periodRollup.gastosHoy, 2)}
                  </span>{' '}
                  · Acumulado del mes ({periodRollup.monthPrefix}):{' '}
                  <span className="font-mono-num font-bold text-[#5B21B6]">
                    {formatMXN(periodRollup.gastosMes, 2)}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-[#55476E]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#16A34A]" />
                  Dentro del techo
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#D97706]" />
                  Preventiva (≥85%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#E11D48]" />
                  Techo excedido
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-0.5 bg-[#1F172B]" />
                  Techo máximo
                </span>
              </div>
            </div>

            <div className="space-y-4">
              {gastoSummaries.map((s) => {
                const limitPct =
                  (s.gastoPresupuestoTotal / maxChartCeiling) * 100;
                const realPct = (s.gastoRealTotal / maxChartCeiling) * 100;
                const margen = roundMoney2(
                  s.gastoPresupuestoTotal - s.gastoRealTotal
                );

                return (
                  <div key={s.sucursal.id} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#1F172B]">
                        {s.sucursal.nombre}
                      </span>
                      <div className="font-mono-num flex items-center gap-3">
                        <span className="text-[#6E5F87]">
                          Techo: {formatMXN(s.gastoPresupuestoTotal, 2)}
                        </span>
                        <span
                          className={`font-bold ${
                            s.excedioPresupuesto
                              ? 'text-[#BE123C]'
                              : s.alertaPreventivaPresupuesto
                                ? 'text-[#B45309]'
                                : 'text-[#15803D]'
                          }`}
                        >
                          Real: {formatMXN(s.gastoRealTotal, 2)}
                          {s.excedioPresupuesto
                            ? ` (Excedido por: +${formatMXN(s.excesoDinero, 2)} / ${formatPercent(s.pctUsoPresupuesto, 1)})`
                            : ` (${formatPercent(s.pctUsoPresupuesto, 1)} · Disponible: ${formatMXN(margen, 2)})`}
                        </span>
                      </div>
                    </div>

                    <div className="relative h-7 w-full rounded-lg bg-[#F5F0FC] overflow-hidden">
                      {/* Real Spending Bar */}
                      <div
                        className={`h-full rounded-lg transition-all duration-300 ${
                          s.excedioPresupuesto
                            ? 'bg-gradient-to-r from-[#FB7185] to-[#E11D48]'
                            : s.alertaPreventivaPresupuesto
                              ? 'bg-gradient-to-r from-[#FBBF24] to-[#D97706]'
                              : 'bg-gradient-to-r from-[#34D399] to-[#16A34A]'
                        }`}
                        style={{
                          width: `${s.gastoRealTotal <= 0 ? 0 : Math.min(100, Math.max(2, realPct))}%`,
                        }}
                      />
                      {/* Budget Ceiling Marker */}
                      <div
                        title={`Techo máximo: ${formatMXN(s.gastoPresupuestoTotal, 2)}`}
                        className="absolute top-0 bottom-0 w-0.5 bg-[#1F172B] z-10"
                        style={{
                          left: `${Math.min(99, Math.max(1, limitPct))}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Detailed Budget Ceiling Table */}
          <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1ECF9]">
              <h3 className="font-display text-sm font-bold text-[#1F172B]">
                Desglose numérico de sobrecostos y margen disponible
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#F1ECF9] bg-[#FAF8FC] text-[12px] font-semibold text-[#6E5F87]">
                    <th className="py-3 px-4">Sucursal</th>
                    <th className="py-3 px-4 text-right">Techo Máximo</th>
                    <th className="py-3 px-4 text-right">Gasto Acumulado</th>
                    <th className="py-3 px-4 text-right">Disponible / Excedido ($)</th>
                    <th className="py-3 px-4 text-right">% del Techo</th>
                    <th className="py-3 px-4 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EEF9] text-sm">
                  {gastoSummaries.map((s) => {
                    const margen = roundMoney2(
                      s.gastoPresupuestoTotal - s.gastoRealTotal
                    );
                    return (
                      <tr key={s.sucursal.id} className="hover:bg-[#FCFAFE]">
                        <td className="py-3.5 px-4 font-semibold text-[#1F172B]">
                          {s.sucursal.nombre}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num text-[#55476E]">
                          {formatMXN(s.gastoPresupuestoTotal, 2)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-num font-bold text-[#1F172B]">
                          {formatMXN(s.gastoRealTotal, 2)}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-num font-semibold ${
                            s.excedioPresupuesto
                              ? 'text-[#BE123C]'
                              : s.alertaPreventivaPresupuesto
                                ? 'text-[#B45309]'
                                : 'text-[#15803D]'
                          }`}
                        >
                          {s.excedioPresupuesto
                            ? `Excedido por: +${formatMXN(s.excesoDinero, 2)}`
                            : `Disponible: ${formatMXN(margen, 2)}`}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-num font-semibold ${
                            s.excedioPresupuesto
                              ? 'text-[#BE123C]'
                              : s.alertaPreventivaPresupuesto
                                ? 'text-[#B45309]'
                                : 'text-[#15803D]'
                          }`}
                        >
                          {formatPercent(s.pctUsoPresupuesto, 1)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          {s.excedioPresupuesto ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#BE123C]">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Excedido
                            </span>
                          ) : s.alertaPreventivaPresupuesto ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                              <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />
                              Preventiva (≥85%)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#15803D]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Dentro del techo
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Expense Movements & Receipts List */}
          <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1ECF9] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#1F172B]">
                  Movimientos de gasto capturados (
                  {scopedRegistros.filter((r) => r.tipo === 'Gasto').length})
                </h3>
                <p className="text-xs text-[#7A6B93]">
                  Revisión de comprobantes en evidencias_controlops y control de
                  capturas.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#F1ECF9] bg-[#FAF8FC] text-[12px] font-semibold text-[#6E5F87]">
                    <th className="py-3 px-4">Sucursal / Fecha</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4 text-right">Monto Real</th>
                    <th className="py-3 px-4">Comprobante</th>
                    {isCreador && (
                      <th className="py-3 px-4 text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EEF9] text-sm">
                  {scopedRegistros
                    .filter((r) => r.tipo === 'Gasto')
                    .map((r) => (
                      <tr key={r.id} className="hover:bg-[#FCFAFE]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#1F172B]">
                            {r.sucursal_nombre}
                          </div>
                          <div className="text-xs text-[#8B7CA5] font-mono-num">
                            {r.fecha} · {r.responsable}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#1F172B]">
                            {r.concepto}
                          </div>
                          <div className="text-xs text-[#8B7CA5]">
                            {r.notas || r.categoria}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1F172B]">
                          {formatMXN(r.monto_real, 2)}
                        </td>
                        <td className="py-3 px-4">
                          {r.evidencia_url ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewReceipt({
                                    url: r.evidencia_url!,
                                    title: `${r.sucursal_nombre} — ${r.concepto}`,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] hover:text-[#DB2777]"
                              >
                                <ImageIcon className="h-3.5 w-3.5" />
                                Ver ticket
                              </button>
                              {isCreador && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      mode: 'photo',
                                      registro: r,
                                    })
                                  }
                                  className="text-[11px] font-medium text-[#BE123C] hover:underline"
                                >
                                  Borrar foto
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#9D8FB5]">
                              Sin archivo
                            </span>
                          )}
                        </td>
                        {isCreador && (
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                            {onUpdateRegistro && (
                              <button
                                type="button"
                                onClick={() => openEditModal(r)}
                                title="Editar monto o datos"
                                aria-label="Editar registro"
                                className="p-1.5 rounded-lg text-[#5B21B6] hover:bg-[#F3ECFC]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'record',
                                  registro: r,
                                })
                              }
                              title="Eliminar registro de gasto"
                              aria-label="Eliminar registro"
                              className="p-1.5 rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'refrendos' && (
        <div className="space-y-6">
          <section className="bg-white rounded-2xl border border-[#EAE3F5] p-5 md:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#1F172B]">
                  Desempeño de refrendos por sucursal
                </h2>
                <p className="text-xs text-[#7A6B93] mt-0.5">
                  Hoy ({todayStr}):{' '}
                  <span className="font-mono-num font-bold text-[#15803D]">
                    {formatMXN(periodRollup.refrendosHoy, 2)}
                  </span>{' '}
                  · Acumulado del mes ({periodRollup.refMonthPrefix}):{' '}
                  <span className="font-mono-num font-bold text-[#DB2777]">
                    {formatMXN(periodRollup.refrendosMes, 2)}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2.5 self-start sm:self-auto">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#55476E]">
                  <span>Mes:</span>
                  <input
                    type="month"
                    aria-label="Mes de refrendos"
                    value={selectedRefrendoMonth}
                    onChange={(e) =>
                      setSelectedRefrendoMonth(
                        e.target.value || todayStr.slice(0, 7)
                      )
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-[#E6DDF5] bg-[#FAF8FC] text-xs font-mono-num font-semibold text-[#5B21B6] focus:outline-none focus:border-[#7C3AED]"
                  />
                </label>
                <TrendingUp className="h-5 w-5 text-[#DB2777] shrink-0" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {refrendoSummaries.map((s) => {
                const diffMeta = roundMoney2(s.montoRefrendos - s.refrendosMeta);
                const enMeta = s.refrendosMeta > 0 && diffMeta >= 0;
                const quickInput = quickRefrendoInputs[s.sucursal.id] ?? '';
                const parsedQuick = parseMoneyInput(quickInput);
                const isQuickBusy = quickSavingBranchId === s.sucursal.id;

                return (
                  <div
                    key={s.sucursal.id}
                    className="rounded-xl border border-[#EAE3F5] bg-[#FCFAFE] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#1F172B] truncate">
                          {s.sucursal.nombre}
                        </h3>
                        <p className="text-xs text-[#7A6B93] truncate">
                          Responsable: {s.sucursal.responsable_caja}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono-num shrink-0 ${
                          enMeta
                            ? 'bg-[#ECFDF5] text-[#15803D]'
                            : 'bg-[#F3ECFC] text-[#6D28D9]'
                        }`}
                      >
                        {formatPercent(s.pctRefrendos, 1)} de meta
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-0.5">
                      <div>
                        <p className="text-[11px] font-medium text-[#7A6B93]">
                          Monto acumulado ({periodRollup.refMonthPrefix})
                        </p>
                        <p className="text-base sm:text-lg font-bold font-mono-num text-[#1F172B]">
                          {formatMXN(s.montoRefrendos, 2)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-medium text-[#7A6B93]">
                          Meta del mes ($)
                        </p>
                        <p className="text-sm sm:text-base font-semibold font-mono-num text-[#55476E]">
                          {formatMXN(s.refrendosMeta, 2)}
                        </p>
                      </div>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-[#EFE9F8] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          enMeta
                            ? 'bg-[#16A34A]'
                            : 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899]'
                        }`}
                        style={{
                          width: `${
                            s.pctRefrendos <= 0
                              ? 0
                              : Math.min(100, Math.max(3, s.pctRefrendos))
                          }%`,
                        }}
                      />
                    </div>

                    <div
                      className={`rounded-lg px-3 py-2 text-xs font-bold font-mono-num flex items-center justify-between border ${
                        s.refrendosMeta <= 0
                          ? 'bg-[#FAF8FC] border-[#EAE3F5] text-[#6E5F87]'
                          : diffMeta >= 0
                            ? 'bg-[#ECFDF5] border-[#BBF7D0] text-[#15803D]'
                            : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                      }`}
                    >
                      <span>
                        {s.refrendosMeta <= 0
                          ? 'Sin meta mensual configurada'
                          : diffMeta >= 0
                            ? `Se pasó por +${formatMXN(diffMeta, 2)}`
                            : `Faltan ${formatMXN(Math.abs(diffMeta), 2)}`}
                      </span>
                      {s.refrendosMeta > 0 && (
                        <span className="text-[11px] font-semibold">
                          {diffMeta >= 0 ? 'Meta cumplida' : 'Por alcanzar'}
                        </span>
                      )}
                    </div>

                    {isCreador && (
                      <div className="pt-1 border-t border-[#EFE9F8] space-y-1.5">
                        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Monto de refrendos para ${s.sucursal.nombre}`}
                            value={quickInput}
                            onChange={(e) =>
                              setQuickRefrendoInputs((prev) => ({
                                ...prev,
                                [s.sucursal.id]: e.target.value,
                              }))
                            }
                            placeholder="Ej. $1,808,484.55"
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-[#E6DDF5] bg-white text-xs font-mono-num text-[#1F172B] focus:outline-none focus:border-[#7C3AED]"
                          />
                          <button
                            type="button"
                            disabled={isQuickBusy || !quickInput.trim()}
                            onClick={() =>
                              void handleQuickRefrendoAction(
                                s.sucursal,
                                'sumar'
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#F3ECFC] hover:bg-[#E7DAFA] text-[#5B21B6] disabled:opacity-45 whitespace-nowrap"
                          >
                            + Sumar
                          </button>
                          <button
                            type="button"
                            disabled={isQuickBusy || !quickInput.trim()}
                            onClick={() =>
                              void handleQuickRefrendoAction(
                                s.sucursal,
                                'fijar'
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-45 whitespace-nowrap"
                          >
                            {isQuickBusy ? 'Guardando...' : 'Fijar total'}
                          </button>
                        </div>
                        {quickInput.trim() && (
                          <p className="text-[10px] font-mono-num text-[#6E5F87]">
                            Monto limpio:{' '}
                            <strong className="text-[#5B21B6]">
                              {formatMXN(parsedQuick, 2)}
                            </strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#F1ECF9]">
              <h3 className="font-display text-sm font-bold text-[#1F172B]">
                Movimientos de refrendos capturados (
                {scopedRegistros.filter((r) => r.tipo === 'Refrendo').length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#F1ECF9] bg-[#FAF8FC] text-[12px] font-semibold text-[#6E5F87]">
                    <th className="py-3 px-4">Fecha / Sucursal</th>
                    <th className="py-3 px-4">Concepto</th>
                    <th className="py-3 px-4 text-right">Monto ($)</th>
                    {isCreador && (
                      <th className="py-3 px-4 text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EEF9] text-sm">
                  {scopedRegistros
                    .filter((r) => r.tipo === 'Refrendo')
                    .map((r) => (
                      <tr key={r.id} className="hover:bg-[#FCFAFE]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#1F172B]">
                            {r.sucursal_nombre}
                          </div>
                          <div className="text-xs text-[#8B7CA5] font-mono-num">
                            {r.fecha} · {r.responsable}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#1F172B]">
                            {r.concepto || 'Captura de refrendos ($)'}
                          </div>
                          <div className="text-xs text-[#8B7CA5]">
                            {r.notas || r.categoria}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1F172B]">
                          {formatMXN(r.monto_real, 2)}
                        </td>
                        {isCreador && (
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                            {onUpdateRegistro && (
                              <button
                                type="button"
                                onClick={() => openEditModal(r)}
                                title="Editar monto o datos"
                                aria-label="Editar refrendo"
                                className="p-1.5 rounded-lg text-[#5B21B6] hover:bg-[#F3ECFC]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'record',
                                  registro: r,
                                })
                              }
                              title="Eliminar registro de refrendo"
                              aria-label="Eliminar refrendo"
                              className="p-1.5 rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'bitacora' && (
        <section className="bg-white rounded-2xl border border-[#EAE3F5] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#F1ECF9]">
            <h2 className="font-display text-sm font-bold text-[#1F172B]">
              Movimientos registrados (tabla gastos_y_refrendos)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#F1ECF9] bg-[#FAF8FC] text-[12px] font-semibold text-[#6E5F87]">
                  <th className="py-3 px-4">Fecha / Sucursal</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Concepto</th>
                  <th className="py-3 px-4 text-right">Monto Real</th>
                  <th className="py-3 px-4 text-right">Techo / Meta</th>
                  <th className="py-3 px-4">Evidencia</th>
                  <th className="py-3 px-4">Notas</th>
                  {isCreador && (
                    <th className="py-3 px-4 text-right">Acciones</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EEF9] text-sm">
                {scopedRegistros.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FCFAFE]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1F172B]">
                        {r.sucursal_nombre}
                      </div>
                      <div className="text-xs text-[#8B7CA5] font-mono-num">
                        {r.fecha} · {r.responsable}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          r.tipo === 'Gasto'
                            ? 'text-[#6D28D9]'
                            : 'text-[#BE185D]'
                        }`}
                      >
                        {r.tipo}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#1F172B]">
                        {r.concepto}
                      </div>
                      <div className="text-xs text-[#8B7CA5]">{r.categoria}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-[#1F172B]">
                      {formatMXN(r.monto_real, 2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-[#6E5F87]">
                      {r.tipo === 'Gasto'
                        ? `Techo ${formatCurrencyClean(r.presupuesto_limite)}`
                        : `Meta ${formatMXN(r.meta_refrendos, 2)}`}
                    </td>
                    <td className="py-3 px-4">
                      {r.evidencia_url ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewReceipt({
                                url: r.evidencia_url!,
                                title: `${r.sucursal_nombre} — ${r.concepto}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5B21B6] hover:text-[#DB2777] whitespace-nowrap"
                          >
                            <ImageIcon className="h-3.5 w-3.5" />
                            Ver foto
                          </button>
                          {isCreador && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  mode: 'photo',
                                  registro: r,
                                })
                              }
                              className="text-[11px] font-medium text-[#BE123C] hover:underline whitespace-nowrap"
                            >
                              Borrar foto
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-[#9D8FB5]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#55476E] max-w-xs truncate">
                      {r.notas || '—'}
                    </td>
                    {isCreador && (
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1">
                        {onUpdateRegistro && (
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            title="Editar registro"
                            aria-label="Editar registro"
                            className="p-1.5 rounded-lg text-[#5B21B6] hover:bg-[#F3ECFC]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              mode: 'record',
                              registro: r,
                            })
                          }
                          title="Eliminar registro"
                          aria-label="Eliminar registro"
                          className="p-1.5 rounded-lg text-[#BE123C] hover:bg-[#FFF1F2]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Register Gasto or Refrendo */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F172B]/40 backdrop-blur-[2px]">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-[#E6DDF5] shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#F1ECF9]">
              <h3 className="font-display text-base font-bold text-[#1F172B]">
                {editingRegistro
                  ? 'Editar monto / registro en gastos_y_refrendos'
                  : 'Registrar movimiento en gastos_y_refrendos'}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-lg text-[#6E5F87] hover:bg-[#F5F0FC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className={`grid gap-3 ${isCreador ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div>
                  <label className="block text-xs font-medium text-[#55476E] mb-1">
                    Tipo de movimiento
                  </label>
                  <select
                    value={form.tipo}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        tipo: e.target.value as 'Gasto' | 'Refrendo',
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-medium"
                  >
                    <option value="Gasto">Gasto operativo</option>
                    <option value="Refrendo">Refrendo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#55476E] mb-1">
                    Sucursal
                  </label>
                  <select
                    disabled={userRole === 'cajera'}
                    value={
                      userRole === 'cajera'
                        ? selectedSucursalId
                        : form.sucursal_id
                    }
                    onChange={(e) => {
                      const nextSucId = e.target.value;
                      setForm({
                        ...form,
                        sucursal_id: nextSucId,
                        presupuesto_limite: String(getBranchTechoGasto(nextSucId)),
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm disabled:opacity-60"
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

                {isCreador && (
                  <div>
                    <label className="block text-xs font-medium text-[#55476E] mb-1">
                      Fecha (MX)
                    </label>
                    <input
                      type="date"
                      required
                      value={form.fecha}
                      onChange={(e) =>
                        setForm({ ...form, fecha: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                    />
                  </div>
                )}
              </div>

              {isCreador && !editingRegistro && (
                <div className="rounded-xl border border-[#EAE3F5] bg-[#FAF8FC] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#5B21B6]">
                      Modo de captura para {(form.fecha || todayStr).slice(0, 7)}
                    </span>
                    <div className="flex items-center gap-1 p-0.5 bg-white border border-[#E6DDF5] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setAmountModalMode('sumar')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                          amountModalMode === 'sumar'
                            ? 'bg-[#7C3AED] text-white'
                            : 'text-[#6E5F87]'
                        }`}
                      >
                        Sumar monto (+ $)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAmountModalMode('fijar')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                          amountModalMode === 'fijar'
                            ? 'bg-[#7C3AED] text-white'
                            : 'text-[#6E5F87]'
                        }`}
                      >
                        Fijar total del mes ($)
                      </button>
                    </div>
                  </div>
                  {(() => {
                    const mKey = (form.fecha || todayStr).slice(0, 7);
                    const targetSuc = sucursales.find(
                      (s) => s.id === form.sucursal_id
                    );
                    const accum = roundMoney2(
                      registros
                        .filter(
                          (r) =>
                            r.tipo === form.tipo &&
                            (r.fecha || '').startsWith(mKey) &&
                            (targetSuc
                              ? matchesSucursalRecord(r, targetSuc)
                              : r.sucursal_id === form.sucursal_id)
                        )
                        .reduce((acc, r) => acc + (Number(r.monto_real) || 0), 0)
                    );
                    const targetOrLimit =
                      form.tipo === 'Gasto'
                        ? getBranchTechoGasto(form.sucursal_id)
                        : roundMoney2(
                            metas?.find((m) => m.sucursal_id === form.sucursal_id)
                              ?.meta_refrendos_mensual ??
                              targetSuc?.meta_refrendos_mensual ??
                              0
                          );
                    const diffVal = roundMoney2(targetOrLimit - accum);
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num text-[#55476E]">
                        <span>
                          Acumulado actual: <strong>{formatMXN(accum, 2)}</strong>
                        </span>
                        <span>
                          {form.tipo === 'Gasto' ? 'Techo máximo:' : 'Meta del mes:'}{' '}
                          <strong>{formatMXN(targetOrLimit, 2)}</strong>
                          {form.tipo === 'Gasto' && targetOrLimit > 0 && (
                            <span
                              className={`ml-1.5 font-semibold ${
                                diffVal < 0
                                  ? 'text-[#BE123C]'
                                  : 'text-[#15803D]'
                              }`}
                            >
                              (
                              {diffVal < 0
                                ? `Excedido +${formatMXN(Math.abs(diffVal), 2)}`
                                : `Disponible ${formatMXN(diffVal, 2)}`}
                              )
                            </span>
                          )}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#55476E] mb-1">
                  Concepto (opcional)
                </label>
                <input
                  type="text"
                  value={form.concepto}
                  onChange={(e) =>
                    setForm({ ...form, concepto: e.target.value })
                  }
                  placeholder={
                    form.tipo === 'Gasto'
                      ? 'Ej. Ajuste mensual de gastos o compra de papelería'
                      : 'Ej. Corte / ajuste mensual de refrendos'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  className={
                    form.tipo === 'Refrendo' ||
                    (isCreador && amountModalMode === 'fijar' && !editingRegistro)
                      ? 'sm:col-span-2'
                      : ''
                  }
                >
                  <label className="block text-xs font-medium text-[#55476E] mb-1">
                    {isCreador &&
                    amountModalMode === 'fijar' &&
                    !editingRegistro
                      ? `Nuevo total acumulado de ${form.tipo === 'Gasto' ? 'gastos' : 'refrendos'} del mes ($)`
                      : 'Monto real ($)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder={
                      form.tipo === 'Gasto'
                        ? 'Ej. $294,878.63'
                        : 'Ej. $1,808,484.55'
                    }
                    value={form.monto_real}
                    onChange={(e) =>
                      setForm({ ...form, monto_real: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                  />
                  {form.monto_real.trim() && (
                    <p className="text-[11px] font-mono-num text-[#6E5F87] mt-1">
                      Monto a guardar en Supabase:{' '}
                      <strong className="text-[#5B21B6]">
                        {formatMXN(parseMoneyInput(form.monto_real), 2)}
                      </strong>
                    </p>
                  )}
                </div>

                {form.tipo === 'Gasto' &&
                  !(isCreador && amountModalMode === 'fijar' && !editingRegistro) && (
                    <div>
                      <label className="block text-xs font-medium text-[#55476E] mb-1">
                        Techo máximo autorizado ($)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Ej. $294,878.63"
                        value={form.presupuesto_limite}
                        onChange={(e) =>
                          setForm({ ...form, presupuesto_limite: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm font-mono-num"
                      />
                    </div>
                  )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#55476E] mb-1">
                  Comprobante / ticket (opcional · bucket evidencias_controlops)
                </label>
                <label className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#C4B5FD] bg-[#FAF7FE] hover:bg-[#F3ECFC] cursor-pointer text-xs font-medium text-[#5B21B6]">
                  <Upload className="h-4 w-4" />
                  <span>
                    {receiptFile
                      ? receiptFile.name
                      : 'Adjuntar foto de recibo o ticket'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      setReceiptFile(e.target.files?.[0] || null)
                    }
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#55476E] mb-1">
                  Notas
                </label>
                <input
                  type="text"
                  value={form.notas}
                  onChange={(e) => setForm({ ...form, notas: e.target.value })}
                  placeholder="Observaciones adicionales..."
                  className="w-full px-3 py-2 rounded-xl border border-[#E6DDF5] text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-[#6E5F87] hover:bg-[#FAF8FC]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#7C3AED] hover:bg-[#6D28D9] text-white disabled:opacity-50"
                >
                  {saving ? 'Guardando...' : 'Guardar registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Receipt Lightbox */}
      {previewReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F172B]/65 backdrop-blur-[2px]"
          onClick={() => setPreviewReceipt(null)}
        >
          <div
            className="max-w-2xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-[#E6DDF5]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#F1ECF9]">
              <p className="text-sm font-semibold text-[#1F172B] truncate">
                {previewReceipt.title}
              </p>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                className="p-1.5 rounded-lg text-[#6E5F87] hover:bg-[#F5F0FC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 bg-[#FAF8FC] flex items-center justify-center">
              <img
                src={previewReceipt.url}
                alt={previewReceipt.title}
                referrerPolicy="no-referrer"
                className="max-h-[70vh] rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal (Creador only) */}
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="¿Seguro que deseas eliminar este registro?"
        detail={
          deleteTarget?.mode === 'photo'
            ? `Se eliminará la fotografía de comprobante de "${deleteTarget.registro.concepto}" del bucket evidencias_controlops.`
            : deleteTarget
              ? `Se eliminará el ${deleteTarget.registro.tipo.toLowerCase()} "${deleteTarget.registro.concepto}" (${deleteTarget.registro.sucursal_nombre}) y su archivo adjunto si existe.`
              : undefined
        }
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            if (deleteTarget.mode === 'photo') {
              await onDeleteEvidenciaRegistro(deleteTarget.registro);
            } else {
              await onDeleteRegistro(deleteTarget.registro);
            }
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
