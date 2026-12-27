import './design.css';

export interface EmptyFormField {
  label: string;
  value?: string;
  source?: { label: string; onClick(): void };
}

export function EmptyForm({ fields }: { fields: EmptyFormField[] }) {
  return (
    <dl className="ds-empty-form">
      {fields.map(field => (
        <div className="ds-empty-form-row" key={field.label}>
          <dt>{field.label}</dt>
          <dd>
            {field.value ? (
              <span className="ds-empty-form-value">{field.value}</span>
            ) : (
              <>
                <span className="ds-empty-form-blank" aria-hidden="true" />
                {field.source && (
                  <button type="button" className="ds-empty-form-source" onClick={field.source.onClick}>{field.source.label}</button>
                )}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
