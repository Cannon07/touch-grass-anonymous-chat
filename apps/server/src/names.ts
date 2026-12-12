import { randomInt } from "node:crypto";

const adjectives =
  "amber bold brave breezy bright brisk calm chirpy clever cosmic curious daring dewy dusky eager early easy fable feral fleet fuzzy gentle giddy golden happy hazy hidden hushed jolly keen kindly lively lucky lunar mellow merry misty mossy nimble patient placid plucky polite quick quiet rapid roaming rustic sandy shy silent sleepy snug solar spry steady sunny swift tidal velvet wandering wild windy witty woolly zesty".split(" ");
const animals =
  "badger beaver beetle bison bittern bobcat bunting cicada crane cricket curlew dormouse dove egret elk falcon ferret finch fox gecko grouse hare hedgehog heron hornet ibis jackdaw kestrel kite lark lemur lynx magpie marmot marten mole moose moth newt nightjar ocelot otter owl partridge pika pipit plover polecat quail rabbit raven robin shrew skylark snail sparrow squirrel starling stoat swallow thrush toad vole warbler weasel wren".split(" ");

const pick = (words: string[]) => words[randomInt(words.length)]!;

export const randomName = () => `${pick(adjectives)}${pick(animals)}${randomInt(10, 1000)}`;
