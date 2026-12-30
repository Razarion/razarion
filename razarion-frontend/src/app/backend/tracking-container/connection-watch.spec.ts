import {ConnectionWatch} from './connection-watch';

describe('ConnectionWatch', () => {
  const genesis = {planetId: 120, name: 'Genesis', path: '', minimalLevel: 1};
  const nemesis = {planetId: 117, name: 'Nemesis', path: '/planet2', minimalLevel: 12};
  const users = (...names: string[]) => names.map(name => ({userId: 'id-' + name, name})) as any[];
  const answers = (onGenesis: any[] | null, onNemesis: any[] | null) =>
    [{server: genesis, result: onGenesis}, {server: nemesis, result: onNemesis}];

  it('takes the first poll as what was already there', () => {
    expect(new ConnectionWatch().update(answers(users('Ann'), users('Bob')))).toEqual({joined: [], left: []});
  });

  it('names the planet of an arrival and of a departure', () => {
    const watch = new ConnectionWatch();
    watch.update(answers(users('Ann'), []));
    expect(watch.update(answers([], users('Bob')))).toEqual({joined: ['Bob (Nemesis)'], left: ['Ann (Genesis)']});
  });

  it('tells the flight to the next planet, also with polls in between', () => {
    const watch = new ConnectionWatch();
    watch.update(answers(users('Ann'), []));
    watch.update(answers([], []));
    expect(watch.update(answers([], users('Ann')))).toEqual({joined: ['Ann (Genesis → Nemesis)'], left: []});
  });

  it('keeps the last picture of a server that does not answer', () => {
    const watch = new ConnectionWatch();
    watch.update(answers(users('Ann'), users('Bob')));
    expect(watch.update(answers(users('Ann'), null))).toEqual({joined: [], left: []});
    expect(watch.update(answers(users('Ann'), users('Bob')))).toEqual({joined: [], left: []});
  });

  it('leaves the planet out where there is only one', () => {
    const watch = new ConnectionWatch();
    watch.update([{server: genesis, result: []}]);
    expect(watch.update([{server: genesis, result: users('Ann')}])).toEqual({joined: ['Ann'], left: []});
  });
});
