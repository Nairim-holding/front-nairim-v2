/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/set-state-in-effect */
"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { X, Check, Calendar } from "lucide-react";
import CalendarButton from '@/components/ui/CalendarPicker/CalendarButton';
import { parseCurrencyFromPTBR } from "@/utils/formatters";
import { formatCurrencyRealtime } from "@/utils/masks";
import { useIsMobile } from '@/hooks/useIsMobile';
import { normalizeSearchText } from "@/utils/normalizeSearchText";

// Definição do tipo corrigido
export interface DynamicFilter {
  field: string;
  type: 'string' | 'date' | 'enum' | 'number' | 'boolean' | 'select' | 'currency';
  label: string;
  description: string;
  searchable?: boolean;
  autocomplete?: boolean;
  inputType?: string;
  values?: any[];
  options?: any[];
  min?: string;
  max?: string;
  dateRange?: boolean;
  /** Renderiza dois campos numéricos (mín/máx) aplicados como intervalo (gte/lte). */
  numberRange?: boolean;
  /** Permite selecionar mais de um valor (condição IN na consulta). */
  multiple?: boolean;
  /** Restringe as opções deste campo às que casam com os valores selecionados em outro filtro. */
  dependsOn?: { field: string; matchKey: string };
}

interface DynamicFilterModalProps {
  visible: boolean;
  setVisible: (visible: boolean) => void;
  onApply: (filters: Record<string, any>) => void;
  onClear: () => void;
  title: string;
  filters: DynamicFilter[];
  initialValues?: Record<string, any>;
  columns?: 1 | 2 | 3 | 4 | 5;
  maxHeight?: string;
  excludeFieldsFromCount?: string[];
}

interface FilterValue {
  value: any;
  value2?: any;
  values?: any[];
  showDropdown?: boolean;
}

// Funções para formatação de telefone
const removePhoneMask = (value: string): string => {
  if (!value) return '';
  return value.replace(/\D/g, '');
};

const formatPhone = (phone: string | null | undefined): string => {
  if (!phone) return '';
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) return cleaned.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  else if (cleaned.length === 11) return cleaned.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  else if (cleaned.length === 12) return cleaned.replace(/(\d{2})(\d{2})(\d{5})(\d{4})/, '+$1 ($2) $3-$4');
  else if (cleaned.length === 13) return cleaned.replace(/(\d{3})(\d{2})(\d{5})(\d{4})/, '+$1 ($2) $3-$4');
  return phone;
};

const isPhoneField = (fieldName: string): boolean => {
  const phoneFields = [
    'telephone', 'phone', 'cellphone', 'mobile', 'celular',
    'whatsapp', 'contact_phone', 'contact_cellphone', 'mobile_phone',
    'home_phone', 'work_phone', 'office_phone', 'business_phone'
  ];
  return phoneFields.some(phoneField => fieldName.toLowerCase().includes(phoneField.toLowerCase()));
};

const isCurrencyField = (fieldName: string, type?: string): boolean => {
  if (type === 'currency') return true;
  if (type === 'string' || type === 'select' || fieldName.endsWith('_count') || fieldName.toLowerCase().includes('due_day')) return false;
  const currencyFields = [
    'value', 'price', 'amount', 'total', 'tax', 'fee', 'valor', 'preco', 'custo', 'pagamento',
    'cota', 'parcela', 'iptu', 'condo_fee', 'property_tax', 'purchase_value', 'rental_value', 'sale_value', 'market_value'
  ];
  return currencyFields.some(currencyField => fieldName.toLowerCase().includes(currencyField.toLowerCase()));
};

const updateDropdownPosition = (field: string, inputRefs: React.MutableRefObject<Record<string, HTMLElement | null>>, dropdownRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>) => {
  const inputEl = inputRefs.current[field];
  const dropdownEl = dropdownRefs.current[field];

  if (inputEl && dropdownEl) {
    const rect = inputEl.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < Math.min(240, dropdownEl.scrollHeight) && above > below;
    dropdownEl.style.maxHeight = Math.min(240, flip ? above : below) + 'px';
    dropdownEl.style.top = (flip ? rect.top - dropdownEl.offsetHeight - 4 : rect.bottom + 4) + 'px';
    dropdownEl.style.left = rect.left + 'px';
    // Auto-largura: pelo menos a largura do campo, cresce até caber a opção mais
    // longa, sem estourar a viewport à direita (teto absoluto de 480px).
    const maxWidth = Math.min(480, window.innerWidth - rect.left - 12);
    dropdownEl.style.width = 'max-content';
    dropdownEl.style.minWidth = rect.width + 'px';
    dropdownEl.style.maxWidth = Math.max(rect.width, maxWidth) + 'px';
  }
};

// Componente de filtro de data com botão que abre o calendário
interface DateRangeFilterProps {
  filter: DynamicFilter;
  filterValue: FilterValue;
  onChange: (from: string, to: string) => void;
  onClear: () => void;
}

export function DateRangeFilter({ filterValue, onChange, onClear }: DateRangeFilterProps) {
  // Helper para converter string de data para Date local (sem timezone issues)
  const parseDateString = (dateStr: string): Date => {
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const hasValue = filterValue.value && filterValue.value2;
  const displayText = hasValue
    ? `${parseDateString(filterValue.value).toLocaleDateString('pt-BR')} - ${parseDateString(filterValue.value2).toLocaleDateString('pt-BR')}`
    : 'Selecionar período';

  return (
    <div className="relative">
      <CalendarButton
        dateRange={{ from: filterValue.value || '', to: filterValue.value2 || '' }}
        onChange={range => onChange(range.from, range.to)}
        className={`w-full flex items-center gap-2 px-3 h-10 bg-surface border border-ui-border rounded-lg hover:border-brand transition-colors text-sm ${hasValue ? 'pr-8' : ''}`}
      >
        <Calendar size={16} className="text-content-muted flex-shrink-0" />
        <span className={`truncate ${hasValue ? 'text-content' : 'text-content-muted'}`}>
          {displayText}
        </span>
      </CalendarButton>

      {hasValue && (
        <button
          type="button"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 hover:bg-surface-subtle rounded"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClear(); }}
          aria-label="Limpar período"
        >
          <X size={14} className="text-content-muted" />
        </button>
      )}
    </div>
  );
}

export default function DynamicFilterModal({
  visible, setVisible, onApply, onClear, title, filters, initialValues = {}, columns, maxHeight, excludeFieldsFromCount = []
}: DynamicFilterModalProps) {
  const [localFilters, setLocalFilters] = useState<Record<string, FilterValue>>({});
  const [searchTerms, setSearchTerms] = useState<Record<string, string>>({});
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const inlineOptions = useIsMobile(639);
  const modalRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // Âncora de posicionamento do dropdown: no multi-seleção aponta para o
  // container do campo (que cresce com os chips), nos demais para o próprio input.
  const inputRefs = useRef<Record<string, HTMLElement | null>>({});
  const innerInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const dropdownRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const visibleFilters = useMemo(() => filters.map(filter => ({
    ...filter,
    multiple: filter.multiple ?? Boolean(filter.options || filter.values),
  })), [filters]);

  // Função para pegar o Label a partir de um Value (ID) na inicialização
  const getLabelForValue = useCallback((filter: DynamicFilter, val: any): string => {
    if (filter.type === 'select' && (filter.options || filter.values)) {
      const options = filter.options || filter.values || [];
      const match = options.find((opt: any) => typeof opt === 'object' && opt !== null && String(opt.value) === String(val));
      if (match) return match.label;
    }
    if (isCurrencyField(filter.field, filter.type) && Number.isFinite(Number(val))) {
      return formatCurrencyRealtime((Number(val) * 100).toFixed(0));
    }
    return String(val);
  }, []);

  useEffect(() => {
    if (visible) {
      const newFilters: Record<string, FilterValue> = {};
      const newSearchTerms: Record<string, string> = {};

      visibleFilters.forEach(filter => {
        const initialValue = initialValues[filter.field];
        const isPhone = isPhoneField(filter.field);
        const isCurrency = isCurrencyField(filter.field, filter.type);

        if (filter.dateRange) {
          if (initialValue && typeof initialValue === 'object' && 'from' in initialValue && 'to' in initialValue) {
            newFilters[filter.field] = { value: initialValue.from, value2: initialValue.to, showDropdown: false };
          } else if (initialValue && typeof initialValue === 'string') {
            newFilters[filter.field] = { value: initialValue, value2: '', showDropdown: false };
          } else {
            newFilters[filter.field] = { value: '', value2: '', showDropdown: false };
          }
          newSearchTerms[filter.field] = '';
        } else if (filter.numberRange) {
          if (initialValue && typeof initialValue === 'object' && ('min' in initialValue || 'max' in initialValue)) {
            newFilters[filter.field] = {
              value: initialValue.min !== undefined && initialValue.min !== null ? formatCurrencyRealtime(String(Math.round(Number(initialValue.min) * 100))) : '',
              value2: initialValue.max !== undefined && initialValue.max !== null ? formatCurrencyRealtime(String(Math.round(Number(initialValue.max) * 100))) : '',
              showDropdown: false
            };
          } else {
            newFilters[filter.field] = { value: '', value2: '', showDropdown: false };
          }
          newSearchTerms[filter.field] = '';
        } else {
          if (initialValue !== undefined && initialValue !== null && initialValue !== '') {
            if (filter.multiple && (filter.type === 'select' || filter.type === 'enum') && typeof initialValue !== 'object') {
              newFilters[filter.field] = { value: '', values: [initialValue] };
              newSearchTerms[filter.field] = '';
            } else if (Array.isArray(initialValue)) {
              // Filtro multi-seleção aplicado anteriormente: vem como array puro (sem wrapper {value,values}).
              newFilters[filter.field] = { value: '', values: initialValue, showDropdown: false };
              newSearchTerms[filter.field] = '';
            } else if (typeof initialValue === 'object' && ('value' in initialValue || 'values' in initialValue)) {
              const { value, value2, values } = initialValue as any;

              if (isPhone && value) {
                newFilters[filter.field] = { value: removePhoneMask(String(value)), showDropdown: false };
                newSearchTerms[filter.field] = String(value);
              } else if (isCurrency && value) {
                const numericVal = parseCurrencyFromPTBR(value);
                newFilters[filter.field] = { value: numericVal, showDropdown: false };
                newSearchTerms[filter.field] = formatCurrencyRealtime((numericVal * 100).toFixed(0));
              } else {
                newFilters[filter.field] = { value: value || '', value2: value2 || '', values: values || [], showDropdown: false };
                if (value) {
                  newSearchTerms[filter.field] = getLabelForValue(filter, value);
                }
              }
            } else {
              if (isPhone) {
                newFilters[filter.field] = { value: removePhoneMask(String(initialValue)), showDropdown: false };
                newSearchTerms[filter.field] = String(initialValue);
              } else if (isCurrency) {
                const numericVal = parseCurrencyFromPTBR(initialValue);
                newFilters[filter.field] = { value: numericVal, showDropdown: false };
                newSearchTerms[filter.field] = formatCurrencyRealtime((numericVal * 100).toFixed(0));
              } else {
                newFilters[filter.field] = { value: initialValue, showDropdown: false };
                newSearchTerms[filter.field] = getLabelForValue(filter, initialValue);
              }
            }
          } else {
            newFilters[filter.field] = { value: '', showDropdown: false };
            newSearchTerms[filter.field] = '';
          }
        }
      });

      setLocalFilters(newFilters);
      setSearchTerms(newSearchTerms);
      setActiveDropdown(null);
    }
  }, [visible, visibleFilters, initialValues, getLabelForValue]);

  const handleClickOutside = useCallback((event: MouseEvent) => {
    const target = event.target as Node;
    let clickedInsideDropdown = false;
    Object.values(dropdownRefs.current).forEach(dropdown => { if (dropdown && dropdown.contains(target)) clickedInsideDropdown = true; });
    Object.values(inputRefs.current).forEach(input => { if (input && input.contains(target)) clickedInsideDropdown = true; });

    // Verificar se clicou no dropdown de data (que está em portal fora do modal)
    const dateRangeDropdown = document.querySelector('[data-date-range-dropdown]');
    if (dateRangeDropdown && dateRangeDropdown.contains(target)) {
      clickedInsideDropdown = true;
    }

    // No celular, o blur fecha a lista depois do clique. Recolhê-la no
    // mousedown deslocaria o controle tocado antes de receber o click.
    if (!inlineOptions && !clickedInsideDropdown && activeDropdown) {
      setLocalFilters(prev => ({ ...prev, [activeDropdown]: { ...prev[activeDropdown], showDropdown: false } }));
      setActiveDropdown(null);
    }
    if (modalRef.current && !modalRef.current.contains(target) && !clickedInsideDropdown) setVisible(false);
  }, [activeDropdown, setVisible, inlineOptions]);

  useEffect(() => {
    if (visible) document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, [visible, handleClickOutside]);

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeDropdown) {
        setLocalFilters(prev => ({ ...prev, [activeDropdown]: { ...prev[activeDropdown], showDropdown: false } }));
        setActiveDropdown(null);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [activeDropdown]);

  useEffect(() => {
    if (!activeDropdown || inlineOptions) return;

    const updateAllDropdownPositions = () => {
      updateDropdownPosition(activeDropdown, inputRefs, dropdownRefs);
    };

    const scrollHandler = () => updateAllDropdownPositions();
    const resizeHandler = () => updateAllDropdownPositions();

    const content = contentRef.current;
    content?.addEventListener('scroll', scrollHandler, true);
    window.addEventListener('resize', resizeHandler);
    const frame = requestAnimationFrame(updateAllDropdownPositions);
    const observer = new ResizeObserver(updateAllDropdownPositions);
    const input = inputRefs.current[activeDropdown];
    if (input) observer.observe(input);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      content?.removeEventListener('scroll', scrollHandler, true);
      window.removeEventListener('resize', resizeHandler);
    };
  }, [activeDropdown, inlineOptions]);

  // Em listas fechadas, o texto digitado serve apenas para localizar opções.
  useEffect(() => {
    if (!activeDropdown || !innerInputRefs.current[activeDropdown]) return;
    const config = visibleFilters.find(f => f.field === activeDropdown);
    if (config?.type === 'string' || config?.type === 'number') return;
    return () => setSearchTerms(prev => ({ ...prev, [activeDropdown]: '' }));
  }, [activeDropdown, visibleFilters]);

  // Limpa (in-place, no draft) os campos que dependem de `changedField` — evita
  // filtros inconsistentes quando o campo "pai" (ex: Categoria) muda ou é limpo.
  const clearDependentFields = useCallback((changedField: string, draft: Record<string, FilterValue>) => {
    visibleFilters.forEach(f => {
      if (f.dependsOn?.field === changedField) {
        draft[f.field] = { value: '', value2: '', values: [], showDropdown: false };
      }
    });
  }, [visibleFilters]);

  const clearDependentSearchTerms = useCallback((changedField: string) => {
    const dependents = visibleFilters.filter(f => f.dependsOn?.field === changedField);
    if (dependents.length === 0) return;
    setSearchTerms(prev => {
      const next = { ...prev };
      dependents.forEach(f => { next[f.field] = ''; });
      return next;
    });
  }, [visibleFilters]);

  // Modificado para aceitar o displayLabel
  const updateFilterValue = useCallback((field: string, key: keyof FilterValue, value: any, displayLabel?: string) => {
    setLocalFilters(prev => {
      const current = prev[field] || {};
      const updatedValue = { ...current, [key]: value, showDropdown: false };
      const next = { ...prev, [field]: updatedValue };
      if (key === 'value') clearDependentFields(field, next);
      return next;
    });

    if (key === 'value' && value !== '') {
      const filter = visibleFilters.find(f => f.field === field);
      if (!filter?.dateRange) {
        setSearchTerms(prev => ({
          ...prev,
          [field]: displayLabel !== undefined ? displayLabel : String(value)
        }));
      }
    }
    if (key === 'value') clearDependentSearchTerms(field);

    if (activeDropdown === field) setActiveDropdown(null);
  }, [activeDropdown, visibleFilters, clearDependentFields, clearDependentSearchTerms]);

  // Alterna um valor dentro do array `values` de um filtro multi-seleção,
  // mantendo o dropdown aberto para permitir escolher vários itens em sequência.
  const handleMultiOptionToggle = useCallback((field: string, value: any) => {
    setLocalFilters(prev => {
      const current = prev[field] || { value: '', values: [] };
      const existingValues: any[] = current.values || [];
      const exists = existingValues.some(v => String(v) === String(value));
      const newValues = exists
        ? existingValues.filter(v => String(v) !== String(value))
        : [...existingValues, value];
      const next = { ...prev, [field]: { ...current, value: '', values: newValues, showDropdown: true } };
      clearDependentFields(field, next);
      return next;
    });
    clearDependentSearchTerms(field);
    setSearchTerms(prev => ({ ...prev, [field]: '' }));
  }, [clearDependentFields, clearDependentSearchTerms]);

  const handleRemoveChipValue = useCallback((field: string, value: any) => {
    setLocalFilters(prev => {
      const current = prev[field] || { value: '', values: [] };
      const newValues = (current.values || []).filter(v => String(v) !== String(value));
      const next = { ...prev, [field]: { ...current, values: newValues } };
      clearDependentFields(field, next);
      return next;
    });
    clearDependentSearchTerms(field);
  }, [clearDependentFields, clearDependentSearchTerms]);

  const handleClearField = useCallback((field: string) => {
    setLocalFilters(prev => {
      const next = { ...prev, [field]: { value: '', value2: '', values: [], showDropdown: false } };
      clearDependentFields(field, next);
      return next;
    });
    setSearchTerms(prev => ({ ...prev, [field]: '' }));
    clearDependentSearchTerms(field);
    if (activeDropdown === field) setActiveDropdown(null);
  }, [activeDropdown, clearDependentFields, clearDependentSearchTerms]);

  const handleApply = () => {
    const simplifiedFilters: Record<string, any> = {};
    Object.entries(localFilters).forEach(([field, filterValue]) => {
      if (!filterValue) return;
      const filterConfig = visibleFilters.find(f => f.field === field);
      if (filterConfig?.dateRange) {
        const hasFrom = filterValue.value !== undefined && filterValue.value !== null && filterValue.value !== '';
        const hasTo = filterValue.value2 !== undefined && filterValue.value2 !== null && filterValue.value2 !== '';
        if (hasFrom && hasTo) simplifiedFilters[field] = { from: filterValue.value, to: filterValue.value2 };
        else if (hasFrom) simplifiedFilters[field] = filterValue.value;
      } else if (filterConfig?.numberRange) {
        const hasMin = filterValue.value !== undefined && filterValue.value !== null && filterValue.value !== '';
        const hasMax = filterValue.value2 !== undefined && filterValue.value2 !== null && filterValue.value2 !== '';
        if (hasMin || hasMax) {
          simplifiedFilters[field] = {
            ...(hasMin ? { min: parseCurrencyFromPTBR(filterValue.value) } : {}),
            ...(hasMax ? { max: parseCurrencyFromPTBR(filterValue.value2) } : {})
          };
        }
      } else {
        const hasValue = filterValue.value !== undefined && filterValue.value !== null && filterValue.value !== '' || (filterValue.values && filterValue.values.length > 0);
        if (hasValue) {
          if (filterValue.values && filterValue.values.length > 0) simplifiedFilters[field] = filterValue.values;
          else if (filterValue.value !== '' && filterValue.value !== null && filterValue.value !== undefined) {
            if (isPhoneField(field)) simplifiedFilters[field] = removePhoneMask(String(filterValue.value));
            else simplifiedFilters[field] = filterValue.value;
          }
        }
      }
    });
    onApply(simplifiedFilters);
  };

  const handleClear = () => {
    const clearedFilters: Record<string, FilterValue> = {};
    const clearedSearchTerms: Record<string, string> = {};
    visibleFilters.forEach(filter => {
      clearedFilters[filter.field] = { value: '', value2: '', values: [], showDropdown: false };
      clearedSearchTerms[filter.field] = '';
    });
    setLocalFilters(clearedFilters);
    setSearchTerms(clearedSearchTerms);
    setActiveDropdown(null);
    onClear();
  };

  const handleInputFocus = useCallback((field: string) => {
    const filter = visibleFilters.find(f => f.field === field);
    if (filter?.autocomplete || filter?.options || filter?.values) {
      if (activeDropdown && activeDropdown !== field) {
        setLocalFilters(prev => ({ ...prev, [activeDropdown]: { ...prev[activeDropdown], showDropdown: false } }));
      }
      setLocalFilters(prev => ({ ...prev, [field]: { ...(prev[field] || {}), showDropdown: true } }));
      setActiveDropdown(field);
    }
  }, [activeDropdown, visibleFilters]);

  const handleInputBlur = useCallback((field: string) => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => {
      // Se o foco voltou ao campo (ex: clique no container dos chips), não fecha.
      if (document.activeElement === innerInputRefs.current[field]) return;
      setLocalFilters(prev => ({ ...prev, [field]: { ...(prev[field] || {}), showDropdown: false } }));
      if (activeDropdown === field) setActiveDropdown(null);
    }, 200);
  }, [activeDropdown]);

  // Modificado para aceitar o displayLabel da opção clicada
  const handleOptionClick = useCallback((field: string, value: any, displayLabel?: string) => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    const filter = visibleFilters.find(f => f.field === field);
    const isPhone = isPhoneField(field);
    const isCurrency = isCurrencyField(field, filter?.type);

    let valueToStore = value;
    if (isPhone && (filter?.autocomplete || filter?.options || filter?.values)) {
      valueToStore = removePhoneMask(String(value));
    } else if (isCurrency && (filter?.autocomplete || filter?.options || filter?.values)) {
      valueToStore = parseCurrencyFromPTBR(String(value));
    }

    updateFilterValue(field, 'value', valueToStore, displayLabel);
  }, [updateFilterValue, visibleFilters]);

  const getFilteredSuggestions = (field: string) => {
    const filter = visibleFilters.find(f => f.field === field);
    const searchTerm = normalizeSearchText(searchTerms[field]);
    if (!filter) return [];

    let source = filter.options || filter.values || [];

    // Restringe as opções às vinculadas aos valores selecionados no filtro "pai"
    // (ex: Subcategoria mostra apenas as da(s) Categoria(s) selecionada(s)).
    if (filter.dependsOn) {
      const parentValue = localFilters[filter.dependsOn.field];
      const parentValues: any[] = parentValue?.values && parentValue.values.length > 0
        ? parentValue.values
        : (parentValue?.value ? [parentValue.value] : []);

      if (parentValues.length > 0) {
        const parentValueSet = new Set(parentValues.map(String));
        const matchKey = filter.dependsOn.matchKey;
        source = source.filter((item: any) => typeof item === 'object' && item !== null && parentValueSet.has(String(item[matchKey])));
      }
    }

    if (filter.type === 'select' && source.length > 0 && typeof source[0] === 'object') {
      const objectSource = source as Array<{ value: any; label: string }>;
      if (searchTerm) return objectSource.filter((item: { value: any; label: string }) => normalizeSearchText(item.label).includes(searchTerm));
      return objectSource;
    }

    if (searchTerm) return source.filter((item: unknown) => {
      if (isPhoneField(field)) return removePhoneMask(String(item)).includes(removePhoneMask(searchTerm));
      if (isCurrencyField(field, filter.type)) return Number(item) === parseCurrencyFromPTBR(searchTerms[field]);
      return normalizeSearchText(String(item)).includes(searchTerm);
    });
    return source;
  };

  // Manipulador compartilhado de digitação nos campos que possuem lista de opções.
  const buildSearchChangeHandler = (filter: DynamicFilter) => {
    return (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      let cleanedValue: any = value;
      let newSearchTerm = value;

      if (isPhoneField(filter.field)) {
        cleanedValue = removePhoneMask(value);
      } else if (isCurrencyField(filter.field, filter.type)) {
        newSearchTerm = formatCurrencyRealtime(value);
        cleanedValue = parseCurrencyFromPTBR(newSearchTerm);
      }

      setSearchTerms(prev => ({ ...prev, [filter.field]: newSearchTerm }));

      // Sem opções marcadas, texto e número ainda aceitam um valor digitado.
      const freeInput = filter.type === 'string' || filter.type === 'number';
      setLocalFilters(prev => {
        const current = prev[filter.field];
        const value = freeInput && !current?.values?.length && newSearchTerm ? cleanedValue : '';
        return { ...prev, [filter.field]: { ...current, value, showDropdown: true } };
      });
      handleInputFocus(filter.field);
    };
  };

  const renderFilterInput = (filter: DynamicFilter) => {
    const filterValue = localFilters[filter.field] || { value: '', showDropdown: false };
    const searchTerm = searchTerms[filter.field] || '';
    const suggestions = getFilteredSuggestions(filter.field);
    const hasSuggestions = suggestions.length > 0;
    const isDropdownOpen = Boolean(filterValue.showDropdown) && activeDropdown === filter.field;
    const isPhone = isPhoneField(filter.field);
    const hasOptions = filter.autocomplete || filter.options || filter.values;
    const isCurrency = isCurrencyField(filter.field, filter.type);

    const isMultiple = Boolean(filter.multiple) && Boolean(hasOptions);
    const selectedValues: any[] = filterValue.values || [];
    const fieldHasValue = isMultiple
      ? selectedValues.length > 0 || (filterValue.value !== '' && filterValue.value != null)
      : (filterValue.value !== undefined && filterValue.value !== null && filterValue.value !== '');
    const showChevron = Boolean(hasOptions);

    // Em uma coluna, a lista ocupa espaço no formulário sem cobrir o campo seguinte.
    const optionsList = (isDropdownOpen && hasOptions) ? (
      <div
        ref={(el) => {
          dropdownRefs.current[filter.field] = el;
        }}
        className="bg-surface border border-ui-border rounded-lg shadow-lg max-h-60 overflow-y-auto"
        style={inlineOptions ? undefined : { position: 'fixed', zIndex: 9999 }}
        onMouseDown={(e) => e.preventDefault()}
      >
        {hasSuggestions ? (
          suggestions.map((suggestion, index) => {
            const option = filter.type === 'select' && suggestion && typeof suggestion === 'object';
            const value = option ? suggestion.value : suggestion;
            const label = option ? suggestion.label : getLabelForValue(filter, value);
            const selected = isMultiple && selectedValues.some(v => String(v) === String(value));
            return (
              <div
                key={index}
                className={`px-3 py-2 hover:bg-surface-subtle cursor-pointer text-sm flex items-center justify-between gap-2 ${selected ? 'bg-brand/5' : ''}`}
                onClick={e => {
                  e.stopPropagation();
                  if (isMultiple) handleMultiOptionToggle(filter.field, value);
                  else handleOptionClick(filter.field, value, label);
                }}
              >
                <span className="whitespace-normal break-words">{label}</span>
                {selected && <Check size={14} className="text-brand flex-shrink-0" />}
              </div>
            );
          })
        ) : (
          <div className="px-3 py-2 text-sm text-content-muted">Nenhuma opção disponível</div>
        )}
      </div>
    ) : null;
    const dropdownElement = optionsList && !inlineOptions ? createPortal(optionsList, document.body) : optionsList;

    return (
      <div className="relative flex flex-col gap-1" key={filter.field}>
        <label className="block text-sm font-medium text-content-secondary truncate">
          {filter.label}
        </label>

        {filter.numberRange ? (
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="decimal"
              className="w-full border border-ui-border rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent h-10"
              placeholder="Mín."
              value={filterValue.value ?? ''}
              onChange={(e) => updateFilterValue(filter.field, 'value', formatCurrencyRealtime(e.target.value))}
            />
            <span className="text-content-muted text-sm">até</span>
            <input
              type="text"
              inputMode="decimal"
              className="w-full border border-ui-border rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent h-10"
              placeholder="Máx."
              value={filterValue.value2 ?? ''}
              onChange={(e) => updateFilterValue(filter.field, 'value2', formatCurrencyRealtime(e.target.value))}
            />
          </div>
        ) : filter.dateRange ? (
          <DateRangeFilter
            filter={filter}
            filterValue={filterValue}
            onChange={(from, to) => {
              updateFilterValue(filter.field, 'value', from);
              updateFilterValue(filter.field, 'value2', to);
            }}
            onClear={() => handleClearField(filter.field)}
          />
        ) : isMultiple ? (
          // Multi-seleção: os itens escolhidos ficam DENTRO do campo, cada um
          // com X para remoção individual; o X à direita limpa todos de uma vez.
          <div className="relative">
            <div
              ref={(el) => { if (el) inputRefs.current[filter.field] = el; }}
              onClick={() => innerInputRefs.current[filter.field]?.focus()}
              className="w-full flex flex-wrap items-center gap-1 min-h-[40px] border border-ui-border rounded-lg px-2 py-1 cursor-text focus-within:ring-2 focus-within:ring-brand focus-within:border-transparent"
            >
              {selectedValues.map((val) => (
                <span
                  key={String(val)}
                  className="inline-flex items-center gap-1 bg-brand/10 text-brand text-xs pl-2 pr-1 py-0.5 rounded-md max-w-full"
                >
                  <span className="truncate">{getLabelForValue(filter, val)}</span>
                  <button
                    type="button"
                    className="hover:bg-brand/20 rounded p-0.5 flex-shrink-0"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleRemoveChipValue(filter.field, val); }}
                    aria-label={`Remover ${getLabelForValue(filter, val)}`}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}

              <input
                ref={(el) => { if (el) innerInputRefs.current[filter.field] = el; }}
                type={filter.inputType || 'text'}
                aria-label={filter.label}
                className="flex-1 min-w-[80px] bg-transparent text-sm focus:outline-none h-7"
                value={searchTerm}
                onChange={buildSearchChangeHandler(filter)}
                onFocus={() => handleInputFocus(filter.field)}
                onBlur={() => handleInputBlur(filter.field)}
                placeholder={selectedValues.length > 0 ? "Adicionar..." : "Selecione..."}
              />

              <div className="flex items-center gap-0.5 ml-auto pl-1 flex-shrink-0">
                {fieldHasValue && (
                  <button
                    type="button"
                    className="p-0.5 hover:bg-surface-subtle rounded transition-colors"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleClearField(filter.field); }}
                    aria-label={`Limpar todos de ${filter.label}`}
                  >
                    <X size={14} className="text-content-muted" />
                  </button>
                )}
                {showChevron && (
                  <button
                    type="button"
                    className="p-0.5 hover:bg-surface-subtle rounded transition-colors"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.preventDefault(); e.stopPropagation();
                      if (isDropdownOpen) {
                        setLocalFilters(prev => ({ ...prev, [filter.field]: { ...(prev[filter.field] || {}), showDropdown: false } }));
                        setActiveDropdown(null);
                      } else {
                        handleInputFocus(filter.field);
                        innerInputRefs.current[filter.field]?.focus();
                      }
                    }}
                    aria-label={`Abrir opções de ${filter.label}`}
                  >
                    <svg className={`w-4 h-4 text-content-placeholder transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                )}
              </div>
            </div>

            {dropdownElement}
          </div>
        ) : (
          <div className="relative">
            <div className="relative">
              <input
                ref={(el) => { if (el) inputRefs.current[filter.field] = el; }}
                type={filter.inputType || 'text'}
                className={`w-full border border-ui-border rounded-lg p-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent h-10 ${
                  showChevron && fieldHasValue ? 'pr-16' : 'pr-10'
                }`}
                value={isCurrency ? searchTerm : (isPhone && hasOptions ? searchTerm : (isPhone ? formatPhone(searchTerm) : searchTerm))}
                onChange={(e) => {
                  const value = e.target.value;
                  let cleanedValue: any = value;
                  let newSearchTerm = value;

                  if (isPhone) {
                    cleanedValue = removePhoneMask(value);
                  } else if (isCurrency) {
                    newSearchTerm = formatCurrencyRealtime(value);
                    cleanedValue = parseCurrencyFromPTBR(newSearchTerm);
                  }

                  setSearchTerms(prev => ({ ...prev, [filter.field]: newSearchTerm }));

                  if (isMultiple) {
                    setLocalFilters(prev => ({
                      ...prev,
                      [filter.field]: { ...(prev[filter.field] || {}), showDropdown: true }
                    }));
                  } else {
                    setLocalFilters(prev => ({
                      ...prev,
                      [filter.field]: { ...(prev[filter.field] || {}), value: cleanedValue, showDropdown: Boolean(newSearchTerm.length > 0 && hasOptions) }
                    }));
                  }

                  if (newSearchTerm.length > 0 && hasOptions) handleInputFocus(filter.field);
                }}
                onFocus={() => handleInputFocus(filter.field)}
                onBlur={() => handleInputBlur(filter.field)}
                placeholder={isCurrency ? "0,00" : (isPhone ? "Ex: (11) 99999-9999" : (isMultiple && selectedValues.length > 0 ? "Adicionar..." : "Digite..."))}
              />

              {fieldHasValue && (
                <button
                  type="button"
                  className={`absolute top-1/2 -translate-y-1/2 p-0.5 hover:bg-surface-subtle rounded ${showChevron ? 'right-8' : 'right-2'}`}
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleClearField(filter.field); }}
                  onMouseDown={(e) => e.preventDefault()}
                  aria-label={`Limpar ${filter.label}`}
                >
                  <X size={14} className="text-content-muted" />
                </button>
              )}

              {showChevron && (
                <button
                  type="button"
                  className="absolute right-2 top-1/2 transform -translate-y-1/2"
                  onClick={(e) => {
                    e.preventDefault();
                    if (isDropdownOpen) {
                      setLocalFilters(prev => ({ ...prev, [filter.field]: { ...(prev[filter.field] || {}), showDropdown: false } }));
                      setActiveDropdown(null);
                    } else {
                      handleInputFocus(filter.field);
                      inputRefs.current[filter.field]?.focus();
                    }
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <svg className={`w-4 h-4 text-content-placeholder transition-transform ${isDropdownOpen ? 'transform rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              )}
            </div>

            {dropdownElement}
          </div>
        )}

      </div>
    );
  };

  const getActiveFilterCount = () => {
    return Object.entries(localFilters).filter(([field, filter]) => {
      if (excludeFieldsFromCount.includes(field)) return false;
      return filter && ((filter.value !== undefined && filter.value !== null && filter.value !== '') ||
      (filter.values && filter.values.length > 0) ||
      (filter.value2 !== undefined && filter.value2 !== null && filter.value2 !== ''));
    }).length;
  };

  if (!visible) return null;

  return (
    <>
      <div className="fixed inset-0 z-[9990] bg-black/50" onClick={() => setVisible(false)} />

      <div
        ref={modalRef}
        className="fixed top-[5%] left-1/2 -translate-x-1/2 z-[9995] bg-surface rounded-xl shadow-2xl border border-ui-border-soft flex flex-col"
        style={{ width: 'min(90vw, 1400px)', maxHeight: maxHeight || '85vh' }}
      >
        <div className="p-4 flex justify-between items-center border-b border-ui-border-soft flex-shrink-0 bg-surface">
          <div>
            <h3 className="text-lg font-semibold text-content">Filtrar {title}</h3>
            <p className="text-sm text-content-muted mt-1">
              {getActiveFilterCount() > 0 ? `${getActiveFilterCount()} filtro(s) ativo(s)` : "Selecione os critérios de filtro"}
            </p>
          </div>
          <button type="button" onClick={() => setVisible(false)} className="p-2 hover:bg-surface-subtle rounded-lg transition-colors flex-shrink-0" aria-label="Fechar filtro">
            <X size={20} className="text-content-secondary" />
          </button>
        </div>

        <div
          ref={contentRef}
          className={`p-4 grid gap-3 flex-1 min-h-0 overflow-y-auto ${
            columns === 3
              ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              : columns === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : columns === 1
                  ? 'grid-cols-1'
                  : columns === 4
                    ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                    : columns === 5
                      ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
          }`}
        >
          {visibleFilters.map((filter) => renderFilterInput(filter))}
        </div>

        <div className="p-4 flex justify-end gap-3 border-t border-ui-border-soft flex-shrink-0 bg-surface">
          <button type="button" onClick={handleClear} className="px-4 py-2 border border-ui-border rounded-lg text-sm font-medium hover:bg-surface-subtle transition-colors">
            Limpar tudo
          </button>
          <button type="button" onClick={handleApply} className="px-4 py-2 bg-gradient-to-r from-brand to-brand-hover text-content-inverse rounded-lg text-sm font-medium hover:opacity-90 transition-opacity flex items-center gap-2">
            <Check size={16} />
            Aplicar filtros
          </button>
        </div>
      </div>
    </>
  );
}
