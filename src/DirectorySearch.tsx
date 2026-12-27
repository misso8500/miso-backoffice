import { useRef } from 'react';
import { Search } from 'lucide-react';

type Props = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  clearFilters: () => void;
};

export default function DirectorySearch({label, placeholder, value, onChange, clearFilters}: Props) {
  const input = useRef<HTMLInputElement>(null);
  function clear() {
    onChange('');
    clearFilters();
    input.current?.focus();
  }
  return <>
    <label className="search-box">
      <Search size={18} aria-hidden="true"/>
      <input ref={input} type="search" aria-label={label} placeholder={placeholder}
        value={value} onChange={event => onChange(event.target.value)}/>
    </label>
    <button type="button" className="secondary-button directory-clear" onClick={clear}>검색·필터 해제</button>
  </>;
}
