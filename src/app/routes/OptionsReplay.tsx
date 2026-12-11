import { OptionsTerminal } from '../../features/options/OptionsTerminal';
import { optionsFixtureAdapter } from '../../features/options/optionsFixture';

export default function OptionsReplay({ page }: { page: 'flow' | 'exposure' }) {
  return <OptionsTerminal adapter={optionsFixtureAdapter} page={page} />;
}
