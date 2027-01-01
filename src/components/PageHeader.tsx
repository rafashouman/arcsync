import type { ReactNode } from 'react';

export default function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return <header className="page-header">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {children && <div className="page-header-actions">{children}</div>}
  </header>;
}
