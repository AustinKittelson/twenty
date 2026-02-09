import { useMutation } from '@apollo/client';

import { Action } from '@/action-menu/actions/components/Action';
import { SCRAPE_COMPANY_DOMAINS } from '@/domain-enrichment/graphql/mutations/scrapeCompanyDomain';
import { contextStoreTargetedRecordsRuleComponentState } from '@/context-store/states/contextStoreTargetedRecordsRuleComponentState';
import { useRecoilComponentValue } from '@/ui/utilities/state/component-state/hooks/useRecoilComponentValue';
import { SnackBarVariant } from '@/ui/feedback/snack-bar-manager/components/SnackBar';
import { useSnackBar } from '@/ui/feedback/snack-bar-manager/hooks/useSnackBar';

export const ScrapeDomainMultipleRecordsAction = () => {
  const { enqueueSnackBar } = useSnackBar();

  const contextStoreTargetedRecordsRule = useRecoilComponentValue(
    contextStoreTargetedRecordsRuleComponentState,
  );

  const selectedRecordIds =
    contextStoreTargetedRecordsRule.mode === 'inclusion'
      ? contextStoreTargetedRecordsRule.selectedRecordIds
      : [];

  const [scrapeCompanyDomains, { loading }] = useMutation(
    SCRAPE_COMPANY_DOMAINS,
    {
      onCompleted: (data) => {
        const result = data.scrapeCompanyDomains;

        enqueueSnackBar(result.message, {
          variant: SnackBarVariant.Success,
        });
      },
      onError: (error) => {
        enqueueSnackBar(`Failed to queue domain scrapes: ${error.message}`, {
          variant: SnackBarVariant.Error,
        });
      },
    },
  );

  const handleClick = async () => {
    if (loading || selectedRecordIds.length === 0) {
      return;
    }

    await scrapeCompanyDomains({
      variables: { companyIds: selectedRecordIds },
    });
  };

  return <Action onClick={handleClick} />;
};
