import { describeOffer } from '../../run/run';
import { MIN_DECK } from '../../run/shop';
import type { Screen as ScreenState } from '../../game/contracts';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon } from '../icons';
import { OfferFace } from '../offer';
import { Button, HpPips, Screen, Stat, ViceBar } from '../widgets';

export function Shop({ screen }: { screen: Extract<ScreenState, { id: 'shop' }> }) {
  const { game, open } = useUi();
  void game.rev.value;
  const run = game.run.value;
  if (!run) return null;
  const { shop } = screen;
  const thin = run.deck.length <= MIN_DECK;

  return (
    <Screen
      name="shop"
      title="Shop"
      sub="Everything has a price. Yours was low."
      aside={<><HpPips hp={run.hp} max={run.maxHp} /><Stat icon="coin" value={run.gold} label="gold" /></>}
    >
      <ul class="stock">
        {shop.items.map((item, i) => {
          const info = describeOffer(run, item.offer);
          const short = !item.sold && run.gold < item.price;
          return (
            <li key={i}>
              <button
                type="button"
                class={`sheet offer kind-${item.offer.kind}${info.rarity ? ` r-${info.rarity}` : ''}${item.sold ? ' sold' : ''}${short ? ' short' : ''}`}
                data-autofocus={i === 0 || undefined}
                aria-disabled={item.sold || short || undefined}
                aria-label={item.sold ? `${info.title}, sold` : `Buy ${info.title} for ${item.price} gold${short ? ', not enough gold' : ''}. ${info.text}`}
                onClick={() => { if (!item.sold) game.buy(i); }}
              >
                <OfferFace offer={item.offer} info={info} />
                <span class="price">{item.sold ? 'Sold' : <><Icon name="coin" />{item.price}</>}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p class="message" role="status">{screen.message}</p>
      <div class="services">
        <Button off={shop.removalUsed || thin || run.gold < shop.removalPrice} onClick={() => game.buyRemoval()}>
          {shop.removalUsed ? 'Card removal used' : thin ? 'Deck too thin to cut' : `Remove a card: ${shop.removalPrice} gold`}
        </Button>
        <Button off={run.gold < shop.rerollPrice} onClick={() => game.reroll()}>Reroll stock: {shop.rerollPrice} gold</Button>
        <Button onClick={() => open({ id: 'deck' })}>View deck: {run.deck.length}</Button>
        <Button kind="primary" class="big leave" onClick={() => game.leave()}><Cut text="Leave shop" /></Button>
      </div>
      <section class="shop-vices">
        <h2>Your vices {run.vices.length}/{run.viceSlots}</h2>
        <ViceBar run={run} onSell={(i) => game.sellVice(i)} />
      </section>
    </Screen>
  );
}
