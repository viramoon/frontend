import { OptionsTerminal } from '../../features/options/OptionsTerminal';
import { optionsFixtureAdapter } from '../../features/options/optionsFixture';

export default function OptionsReplay({
  page,
  embedded,
}: {
  page: 'flow' | 'exposure';
  embedded?: boolean;
}) {
  return (
    <OptionsTerminal
      adapter={optionsFixtureAdapter}
      page={page}
      embedded={embedded}
    />
  );
}
