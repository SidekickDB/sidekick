import { init } from '@sidekickdb/react';
import { useMemo } from 'react';

type SidekickReactClient = ReturnType<typeof init>;
export const useStableDB = ({
  appId,
  apiURI,
  websocketURI,
  adminToken,
}: {
  appId: string;
  apiURI: string;
  websocketURI: string;
  adminToken?: string;
}) => {
  const connection = useMemo<SidekickReactClient>(
    () =>
      init({
        appId,
        apiURI,
        websocketURI,
        // @ts-ignore
        __adminToken: adminToken,
        disableValidation: true,
        devtool: false,
      }),
    [appId, apiURI, websocketURI, adminToken],
  );

  return connection;
};
