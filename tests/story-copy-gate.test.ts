import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  NO_PUBLIC_CAPABILITIES,
  publicCapabilitiesFrom,
} from '../apps/web/lib/public-capabilities';

// "Prepare a story copy" starts the path to publishing an own story. While
// PUBLICATIONS_ENABLED is off the path cannot end in a publication, so the
// button stays hidden and comes back with the switch (audit AW-001,
// ROADMAP_HU.md "Kész, de kikapcsolt funkciók").
describe('the story copy button follows the publishing switch', () => {
  const life = readFileSync('apps/web/components/life-experience.tsx', 'utf8');
  const experience = readFileSync('apps/web/components/experience.tsx', 'utf8');

  it('renders the copy link only when publications are enabled', () => {
    expect(life).toMatch(
      /\{publicationsEnabled &&\s+detail\.periods\.length > 0 &&[\s\S]{0,1400}href=\{`\/preview\/\$\{b\.id\}`\}/,
    );
    expect(life).toMatch(/publicationsEnabled = false,/);
  });

  it('takes the flag from the server-reported public capabilities', () => {
    expect(experience).toMatch(
      /publicationsEnabled=\{publicAreas\.publications\}/,
    );
    expect(NO_PUBLIC_CAPABILITIES.publications).toBe(false);
    expect(publicCapabilitiesFrom({ publications: true }).publications).toBe(
      true,
    );
    expect(publicCapabilitiesFrom({}).publications).toBe(false);
  });
});
