import { useCallback, useMemo, useState } from "react";
import {
	LocalStorageKey,
	readLocalStorageItem,
	removeLocalStorageItem,
	writeLocalStorageItem,
} from "@/storage/local-storage-store";

/** Support cards in the project sidebar that the user can hide and later restore. */
export type ProjectNavigationSupportCardId = "betaNotice" | "shortcuts";

const SUPPORT_CARD_IDS: readonly ProjectNavigationSupportCardId[] = ["betaNotice", "shortcuts"];

const SUPPORT_CARD_STORAGE_KEYS: Record<ProjectNavigationSupportCardId, LocalStorageKey> = {
	betaNotice: LocalStorageKey.BetaNoticeDismissed,
	shortcuts: LocalStorageKey.ShortcutsCardDismissed,
};

type DismissedSupportCards = Record<ProjectNavigationSupportCardId, boolean>;

const NO_CARDS_DISMISSED: DismissedSupportCards = { betaNotice: false, shortcuts: false };

function readDismissedSupportCards(): DismissedSupportCards {
	return {
		betaNotice: readLocalStorageItem(SUPPORT_CARD_STORAGE_KEYS.betaNotice) === "true",
		shortcuts: readLocalStorageItem(SUPPORT_CARD_STORAGE_KEYS.shortcuts) === "true",
	};
}

export interface ProjectNavigationSupportCards {
	dismissedCards: DismissedSupportCards;
	/** Cards the user has hidden, in sidebar order. Empty when nothing is hidden. */
	hiddenCardIds: ProjectNavigationSupportCardId[];
	dismissCard: (cardId: ProjectNavigationSupportCardId) => void;
	restoreCards: () => void;
}

/**
 * Dismissal state shared by the sidebar support cards and the "show again" row at the bottom of
 * the sidebar, so hiding a card there can be undone from the same place.
 */
export function useProjectNavigationSupportCards(): ProjectNavigationSupportCards {
	const [dismissedCards, setDismissedCards] = useState(readDismissedSupportCards);

	const dismissCard = useCallback((cardId: ProjectNavigationSupportCardId) => {
		writeLocalStorageItem(SUPPORT_CARD_STORAGE_KEYS[cardId], "true");
		setDismissedCards((current) => (current[cardId] ? current : { ...current, [cardId]: true }));
	}, []);

	const restoreCards = useCallback(() => {
		for (const storageKey of Object.values(SUPPORT_CARD_STORAGE_KEYS)) {
			removeLocalStorageItem(storageKey);
		}
		setDismissedCards(NO_CARDS_DISMISSED);
	}, []);

	const hiddenCardIds = useMemo(() => SUPPORT_CARD_IDS.filter((cardId) => dismissedCards[cardId]), [dismissedCards]);

	return { dismissedCards, hiddenCardIds, dismissCard, restoreCards };
}
