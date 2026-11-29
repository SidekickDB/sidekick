import { tx, id, i, SidekickReactAbstractDatabase } from '@sidekickdb/react';

import EphemeralAppPage, {
  ResetButton,
} from '../../components/EphemeralAppPage';

const schema = i.schema({
  entities: {
    items: i.entity({
      val: i.string().indexed().optional(),
    }),
    link: i.entity({
      val: i.string().indexed().optional(),
    }),
  },
  links: {
    valLink: {
      forward: {
        on: 'items',
        has: 'one',
        label: 'link',
      },
      reverse: {
        on: 'link',
        has: 'many',
        label: 'items',
      },
    },
  },
});

function Example({ db }: { db: SidekickReactAbstractDatabase<typeof schema> }) {
  const { data } = db.useQuery({ items: {} });

  const { data: isEquality } = db.useQuery({
    items: { $: { where: { val: { $like: '%Go Team SidekickDB%' } } } },
  });

  const { data: isStartsWith } = db.useQuery({
    items: { $: { where: { val: { $like: '%Go%' } } } },
  });

  const { data: isEndsWith } = db.useQuery({
    items: { $: { where: { val: { $like: '%SidekickDB%' } } } },
  });

  const { data: isContains } = db.useQuery({
    items: { $: { where: { val: { $like: '%Team%' } } } },
  });

  const { data: isContainsLink } = db.useQuery({
    items: { $: { where: { 'link.val': { $like: '%moop%' } } } },
  });

  console.log({
    data,
    isEquality,
    isStartsWith,
    isEndsWith,
    isContains,
    isContainsLink,
  });
  return (
    <div>
      <div>
        <button
          className="m-2 bg-black p-2 text-white"
          onClick={() =>
            db.transact(tx.items[id()].update({ val: 'Go Team SidekickDB' }))
          }
        >
          Create item with val = "Go Team SidekickDB"
        </button>
        <button
          className="m-2 bg-black p-2 text-white"
          onClick={() =>
            db.transact(tx.items[id()].update({ val: 'SidekickDB' }))
          }
        >
          Create item with val = "SidekickDB"
        </button>
        <button
          className="m-2 bg-black p-2 text-white"
          onClick={() => db.transact(tx.items[id()].update({ val: null }))}
        >
          Create item with val = null
        </button>
        <button
          className="m-2 bg-black p-2 text-white"
          onClick={() => {
            const linkId = id();
            db.transact([
              tx.link[linkId].update({ val: 'super moop' }),
              tx.items[id()].update({}).link({ link: linkId }),
            ]);
          }}
        >
          Create link with val = "super moop"
        </button>
        <button
          className="m-2 bg-black p-2 text-white"
          onClick={() => {
            const linkId = id();
            db.transact([
              tx.link[linkId].update({ val: 'womp' }),
              tx.items[id()].update({}).link({ link: linkId }),
            ]);
          }}
        >
          Create link with val = "womp"
        </button>
        <ResetButton
          className="m-2 bg-black p-2 text-white"
          label="Start over"
        />
      </div>
      <div className="p-2"></div>
      <div className="flex">
        <div className="p-2">
          <details open>
            <summary>All items ({data?.items.length || 0}):</summary>

            {data?.items.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    db.transact([tx.items[item.id].delete()]);
                  }}
                >
                  X
                </button>{' '}
                val ={' '}
                {item.val === undefined
                  ? 'undefined'
                  : JSON.stringify(item.val)}
              </div>
            ))}
          </details>
        </div>
        <div className="p-2">
          <details open>
            <summary>
              equals 'Go Team SidekickDB': ({isEquality?.items.length || 0}):
            </summary>

            {isEquality?.items.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    db.transact([tx.items[item.id].delete()]);
                  }}
                >
                  X
                </button>{' '}
                val ={' '}
                {item.val === undefined
                  ? 'undefined'
                  : JSON.stringify(item.val)}
              </div>
            ))}
          </details>
        </div>
        <div className="p-2">
          <details open>
            <summary>
              starts with 'Go%' ({isStartsWith?.items.length || 0}):
            </summary>

            {isStartsWith?.items.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    db.transact([tx.items[item.id].delete()]);
                  }}
                >
                  X
                </button>{' '}
                val ={' '}
                {item.val === undefined
                  ? 'undefined'
                  : JSON.stringify(item.val)}
              </div>
            ))}
          </details>
        </div>
        <div className="p-2">
          <details open>
            <summary>
              ends with "SidekickDB" ({isEndsWith?.items.length || 0}):
            </summary>

            {isEndsWith?.items.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    db.transact([tx.items[item.id].delete()]);
                  }}
                >
                  X
                </button>{' '}
                val ={' '}
                {item.val === undefined
                  ? 'undefined'
                  : JSON.stringify(item.val)}
              </div>
            ))}
          </details>
        </div>
        <div className="p-2">
          <details open>
            <summary>
              links like "%moop%" ({isContainsLink?.items.length || 0}):
            </summary>

            {isContainsLink?.items.map((item) => (
              <div key={item.id}>
                <button
                  onClick={() => {
                    db.transact([tx.items[item.id].delete()]);
                  }}
                >
                  X
                </button>{' '}
                val ={' '}
                {item.val === undefined
                  ? 'undefined'
                  : JSON.stringify(item.val)}
              </div>
            ))}
          </details>
        </div>
      </div>
    </div>
  );
}

function Page() {
  return <EphemeralAppPage Component={Example} schema={schema} />;
}

export default Page;
