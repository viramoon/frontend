import { OptionsTerminal } from '../../features/options/OptionsTerminal';
import { optionsFixtureAdapter } from '../../features/options/optionsFixture';

export default function OptionsReplay({
  page,
  embedded,
  instrument,
}: {
  page: 'flow' | 'exposure';
  embedded?: boolean;
  instrument?: string;
}) {
  return (
    <OptionsTerminal
      adapter={optionsFixtureAdapter}
      page={page}
      embedded={embedded}
      instrument={instrument}
    />
  );
}
