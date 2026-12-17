import { render } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';

import { Providers } from '@/app/providers';

/** Render trong đúng bộ provider của app (`app/providers.tsx`). */
export function renderApp(ui: ReactElement, { strict = false }: { strict?: boolean } = {}) {
  const tree = <Providers>{ui}</Providers>;
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}
